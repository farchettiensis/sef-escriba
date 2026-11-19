import { execFile } from 'node:child_process'

/*
|--------------------------------------------------------------------------
| ffprobe e ffmpeg com o mínimo de poder (C16)
|--------------------------------------------------------------------------
|
| Sempre por `execFile`, com a lista de argumentos e caminhos do próprio
| worker: nunca shell, nunca o nome original do arquivo. Os dois só abrem
| arquivos locais (`-protocol_whitelist file`) e só com os demuxers da lista
| (`-format_whitelist`), inclusive na detecção: uma playlist que mandaria o
| ffmpeg abrir outro arquivo ou a rede nem chega a ser lida.
|
*/

/** Até 90 minutos de áudio (C16). */
export const MAX_DURATION_MS = 90 * 60 * 1000

/** Saída: Opus mono 16 kHz a 24 kbps, uns 11 MB por hora. Folga para o cabeçalho. */
const MAX_OUTPUT_BYTES = 20 * 1024 * 1024

/*
 * A conversão corta 1 s depois do limite; o convertido com mais de meio
 * segundo além dele veio de um original que mentiu a duração. A folga cobre o
 * enchimento do Opus num áudio de exatos 90 minutos.
 */
const CONVERT_CAP_MS = MAX_DURATION_MS + 1000
const CONVERTED_LIMIT_MS = MAX_DURATION_MS + 500

const PROBE_TIMEOUT_MS = 30_000
const CONVERT_TIMEOUT_MS = 10 * 60_000

/*
 * Demuxer do ffmpeg para cada `format_name` que o ffprobe devolve. A família
 * mov cobre mp4 e m4a; ogg cobre opus.
 */
const DEMUXERS: Record<string, string> = {
  'mp3': 'mp3',
  'mov,mp4,m4a,3gp,3g2,mj2': 'mov',
  'ogg': 'ogg',
  'wav': 'wav',
  'aac': 'aac',
}

const WHITELIST = [...new Set(Object.values(DEMUXERS))].join(',')

/** O arquivo não serve, por um motivo que a pessoa entende; tentar de novo não muda nada. */
export class AudioRejected extends Error {
  constructor(readonly reason: string) {
    super(reason)
  }
}

export const REJECTIONS = {
  notAudio: 'O arquivo não é um áudio num formato aceito.',
  tooLong: 'O áudio passa de 90 minutos.',
  unknownDuration: 'Não foi possível saber a duração do áudio.',
  convertFailed: 'Não foi possível converter o áudio.',
  convertTimeout: 'A conversão do áudio passou do tempo máximo.',
} as const

export type Probe = { demuxer: string; durationMs: number }

/**
 * Decide, pela saída JSON do ffprobe, se o arquivo segue: formato da lista,
 * um stream de áudio, duração conhecida e até 90 minutos.
 */
export function judgeProbe(output: unknown, limitMs = MAX_DURATION_MS): Probe {
  const data = (output ?? {}) as {
    format?: { format_name?: unknown; duration?: unknown }
    streams?: Array<{ codec_type?: unknown }>
  }
  const name = data.format?.format_name
  const demuxer = typeof name === 'string' ? DEMUXERS[name] : undefined
  const hasAudio = (data.streams ?? []).some((stream) => stream?.codec_type === 'audio')
  if (!demuxer || !hasAudio) throw new AudioRejected(REJECTIONS.notAudio)

  const seconds = Number(data.format?.duration)
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new AudioRejected(REJECTIONS.unknownDuration)
  }
  const durationMs = Math.round(seconds * 1000)
  if (durationMs > limitMs) throw new AudioRejected(REJECTIONS.tooLong)
  return { demuxer, durationMs }
}

export function probeArgs(input: string): string[] {
  return [
    '-v',
    'error',
    '-protocol_whitelist',
    'file',
    '-format_whitelist',
    WHITELIST,
    '-show_entries',
    'format=format_name,duration:stream=codec_type',
    '-of',
    'json',
    `file:${input}`,
  ]
}

/** O formato vem forçado (`-f`), o detectado pelo ffprobe: nada de nova detecção. */
export function convertArgs(input: string, output: string, demuxer: string): string[] {
  if (!Object.values(DEMUXERS).includes(demuxer)) throw new Error('demuxer is not in the list')
  return [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
    '-protocol_whitelist',
    'file',
    '-format_whitelist',
    demuxer,
    '-f',
    demuxer,
    '-i',
    `file:${input}`,
    '-map',
    '0:a:0',
    '-map_metadata',
    '-1',
    '-vn',
    '-sn',
    '-dn',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-c:a',
    'libopus',
    '-b:a',
    '24k',
    '-application',
    'voip',
    /* Um pouco além do limite: um original mais longo que o cabeçalho diz aparece no convertido. */
    '-t',
    String(CONVERT_CAP_MS / 1000),
    '-fs',
    String(MAX_OUTPUT_BYTES),
    '-f',
    'ogg',
    '-y',
    `file:${output}`,
  ]
}

const SYSTEM_ERRORS = new Set(['ENOENT', 'EACCES', 'EAGAIN', 'ENOMEM', 'EMFILE'])

type Run = { stdout: string; failed: false } | { failed: true; timedOut: boolean }

/**
 * Roda o binário. Falha de execução volta como resultado; binário ausente ou
 * outro erro do sistema é lançado, para a fila tentar de novo.
 */
function run(command: string, args: string[], timeout: number, signal?: AbortSignal): Promise<Run> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024, signal, windowsHide: true },
      (error, stdout) => {
        if (!error) return resolve({ stdout, failed: false })
        /* Job cancelado, ou o sistema não conseguiu rodar o binário: não é culpa do arquivo. */
        const code = (error as NodeJS.ErrnoException).code
        if (signal?.aborted || (typeof code === 'string' && SYSTEM_ERRORS.has(code))) {
          return reject(error)
        }
        /* Saída demais também mata o processo; só o tempo máximo é "tempo esgotado". */
        const timedOut =
          (error as { killed?: boolean }).killed === true &&
          code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
        resolve({ failed: true, timedOut })
      }
    )
  })
}

export async function probe(
  input: string,
  signal?: AbortSignal,
  limitMs = MAX_DURATION_MS
): Promise<Probe> {
  const result = await run('ffprobe', probeArgs(input), PROBE_TIMEOUT_MS, signal)
  if (result.failed) throw new AudioRejected(REJECTIONS.notAudio)
  let output: unknown
  try {
    output = JSON.parse(result.stdout)
  } catch {
    throw new AudioRejected(REJECTIONS.notAudio)
  }
  return judgeProbe(output, limitMs)
}

/** A duração real, lida do convertido; passou do limite, o original mentiu a duração. */
export function probeConverted(output: string, signal?: AbortSignal): Promise<Probe> {
  return probe(output, signal, CONVERTED_LIMIT_MS)
}

export async function convert(
  input: string,
  output: string,
  demuxer: string,
  signal?: AbortSignal
): Promise<void> {
  const result = await run(
    'ffmpeg',
    convertArgs(input, output, demuxer),
    CONVERT_TIMEOUT_MS,
    signal
  )
  if (result.failed) {
    throw new AudioRejected(result.timedOut ? REJECTIONS.convertTimeout : REJECTIONS.convertFailed)
  }
}
