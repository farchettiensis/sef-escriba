import vine, { errors as vineErrors } from '@vinejs/vine'
import logger from '@adonisjs/core/services/logger'

/*
|--------------------------------------------------------------------------
| Cliente da Groq (B7, C21, C23)
|--------------------------------------------------------------------------
|
| Uma chamada só: o áudio convertido vai para o Whisper e o texto com os
| tempos volta. Endereço fixo, sem seguir redirecionamento, tempo máximo,
| resposta limitada em tamanho e conferida por esquema. O motor recebe o áudio
| e nada mais: nem título, nem nome de arquivo, nem quem enviou (ADR 0001).
|
| O log leva status, id do pedido, tempo e cabeçalhos de limite da Groq; nunca o corpo da resposta
| nem a chave (C23).
|
*/

export const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions'
export const GROQ_MODEL = 'whisper-large-v3'

/** Uns 15 MB de Opus para 90 minutos; a Groq costuma responder em segundos. */
export const REQUEST_TIMEOUT_MS = 5 * 60_000

/*
 * 90 minutos em `verbose_json` dão uns mil segmentos, menos de 2 MB. O teto
 * fica bem acima disso e bem abaixo do que incomodaria o worker.
 */
export const MAX_RESPONSE_BYTES = 10 * 1024 * 1024
export const MAX_SEGMENTS = 5000

/** O Whisper às vezes fecha o último segmento um pouco depois do fim do áudio. */
export const END_TOLERANCE_S = 2

/** Espera pedida acima disto, num 429, é a cota do dia (#41). */
export const QUOTA_AFTER_S = 3600

/**
 * Por que a chamada não deu certo. `retry` é passageiro (rede, tempo, 429 da
 * hora, 5xx): a fila tenta de novo. `quota` é o 429 da cota do dia: a mensagem
 * espera a cota voltar (`app/services/transcription.ts`). Os outros não mudam
 * se repetidos agora.
 */
export type GroqFailure =
  'retry' | 'quota' | 'refused' | 'unauthorized' | 'malformed' | 'unconfigured'

export class GroqError extends Error {
  /**
   * @param waitS a espera pedida num 429, em segundos, lida do `retry-after`;
   * nunca do corpo (C23).
   */
  constructor(
    readonly kind: GroqFailure,
    readonly status?: number,
    readonly waitS?: number
  ) {
    super(status ? `groq ${kind} (${status})` : `groq ${kind}`)
  }
}

/** O texto que a pessoa lê em `failure_reason` para cada falha que não se repete. */
export const GROQ_REASONS: Record<Exclude<GroqFailure, 'retry' | 'quota'>, string> = {
  refused: 'O serviço de transcrição recusou este áudio.',
  unauthorized: 'O serviço de transcrição recusou o acesso do Escriba. Avise o administrador.',
  malformed: 'O serviço de transcrição respondeu de um jeito inesperado. Tente de novo mais tarde.',
  unconfigured: 'O serviço de transcrição não está configurado. Avise o administrador.',
}

const responseSchema = vine.create({
  text: vine.string(),
  language: vine.string().maxLength(32).optional(),
  duration: vine.number({ strict: true }).min(0),
  segments: vine
    .array(
      vine.object({
        start: vine.number({ strict: true }).min(0),
        end: vine.number({ strict: true }).min(0),
        text: vine.string(),
        avg_logprob: vine.number({ strict: true }).max(0),
        no_speech_prob: vine.number({ strict: true }).range([0, 1]).optional(),
      })
    )
    .maxLength(MAX_SEGMENTS),
})

/** O que se guarda em `engine_transcripts.payload`: a resposta conferida, sem os tokens. */
export type GroqTranscript = Awaited<ReturnType<(typeof responseSchema)['validate']>>

/**
 * Confere a resposta: o esquema, e cada segmento com fim depois do início, em
 * ordem, e dentro da duração do áudio. Lança `GroqError('malformed')`.
 */
export async function parseTranscript(body: unknown): Promise<GroqTranscript> {
  let transcript: GroqTranscript
  try {
    transcript = await responseSchema.validate(body)
  } catch (error) {
    if (error instanceof vineErrors.E_VALIDATION_ERROR) throw new GroqError('malformed')
    throw error
  }
  const limit = transcript.duration + END_TOLERANCE_S
  let previous = 0
  for (const segment of transcript.segments) {
    if (segment.end < segment.start || segment.start < previous || segment.end > limit) {
      throw new GroqError('malformed')
    }
    previous = segment.start
  }
  return transcript
}

type Fetch = typeof globalThis.fetch

export type GroqClientOptions = {
  apiKey: () => string | undefined
  fetch?: Fetch
  timeoutMs?: number
}

export class GroqClient {
  constructor(private options: GroqClientOptions) {}

  /**
   * Transcreve o áudio convertido (Opus em Ogg). Lança `GroqError`. Com
   * `durationS`, um 429 de espera curta com folga na cota da hora é
   * reconhecido como a cota do dia.
   */
  async transcribe(
    audio: Uint8Array<ArrayBuffer>,
    options: { signal?: AbortSignal; durationS?: number } = {}
  ): Promise<GroqTranscript> {
    const { signal, durationS } = options
    const apiKey = this.options.apiKey()
    if (!apiKey) throw new GroqError('unconfigured')

    const form = new FormData()
    /* Nome fixo: o nome original do arquivo não sai daqui (ADR 0001). */
    form.append('file', new Blob([audio], { type: 'audio/ogg' }), 'audio.ogg')
    form.append('model', GROQ_MODEL)
    form.append('response_format', 'verbose_json')
    form.append('language', 'pt')
    form.append('timestamp_granularities[]', 'segment')
    form.append('temperature', '0')

    const timeout = AbortSignal.timeout(this.options.timeoutMs ?? REQUEST_TIMEOUT_MS)
    const fetch = this.options.fetch ?? globalThis.fetch
    const startedAt = performance.now()
    let response: Response
    try {
      response = await fetch(GROQ_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, accept: 'application/json' },
        body: form,
        redirect: 'error',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      })
    } catch {
      /* Rede, DNS, tempo esgotado. O erro do fetch não vai para o log: pode citar o pedido. */
      if (signal?.aborted) throw new GroqError('retry')
      logger.warn({ timedOut: timeout.aborted }, 'groq sem resposta')
      throw new GroqError('retry')
    }

    const requestId = response.headers.get('x-request-id')?.slice(0, 64)
    // B7, C22, C23: só limites conhecidos e valores curtos no formato de cota.
    const rateLimits: Record<string, string> = {}
    for (const dimension of ['audio-seconds', 'requests']) {
      for (const field of ['limit', 'remaining', 'reset']) {
        const name = `x-ratelimit-${field}-${dimension}`
        const value = response.headers.get(name)
        const format = field === 'reset' ? /^(\d+(\.\d+)?(ms|s|m|h|d))+$/ : /^\d+(\.\d+)?$/
        if (value && value.length <= 64 && format.test(value)) rateLimits[name] = value
      }
    }
    logger.info(
      {
        status: response.status,
        requestId,
        elapsedMs: Math.round(performance.now() - startedAt),
        rateLimits,
      },
      'groq respondeu'
    )
    if (!response.ok) {
      void response.body?.cancel().catch(() => {})
      const limited = response.status === 429
      const waitS = limited ? retryAfter(response.headers.get('retry-after')) : undefined
      const hourLeftS = limited
        ? seconds(response.headers.get('x-ratelimit-remaining-audio-seconds'))
        : undefined
      const kind = failureFor(response.status, { waitS, hourLeftS, durationS })
      logger.warn(
        { status: response.status, requestId, kind, waitS, hourLeftS },
        'groq recusou o pedido'
      )
      throw new GroqError(kind, response.status, waitS)
    }

    let text: string
    try {
      text = await readLimited(response, MAX_RESPONSE_BYTES)
    } catch (error) {
      if (error instanceof GroqError) {
        logger.warn({ requestId }, 'groq respondeu demais')
        throw error
      }
      throw new GroqError('retry')
    }

    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      body = undefined
    }
    try {
      return await parseTranscript(body)
    } catch (error) {
      if (error instanceof GroqError) logger.warn({ requestId }, 'groq respondeu fora do esquema')
      throw error
    }
  }
}

type Limits = { waitS?: number; hourLeftS?: number; durationS?: number }

/*
 * Os cabeçalhos `x-ratelimit-*-audio-seconds` da Groq só descrevem a janela de
 * uma hora (docs/engenharia/groq.md); nenhum fala da cota do dia. Dois sinais,
 * só de cabeçalhos, separam as duas:
 *   - espera de mais de 1 hora: a da hora nunca passa disso;
 *   - espera de qualquer tamanho com a hora tendo folga para o áudio inteiro:
 *     não foi a hora que recusou.
 * Sem espera, não há horário para aguardar: fica com a fila.
 */
function failureFor(status: number, limits: Limits): GroqFailure {
  if (status === 429 && limits.waitS !== undefined) {
    if (limits.waitS > QUOTA_AFTER_S) return 'quota'
    const { hourLeftS, durationS } = limits
    if (hourLeftS !== undefined && durationS !== undefined && hourLeftS >= durationS) return 'quota'
  }
  if (status === 429 || status === 408 || status >= 500) return 'retry'
  if (status === 401 || status === 403) return 'unauthorized'
  return 'refused'
}

/** `retry-after` em segundos ou em data HTTP; qualquer outra coisa é nenhuma espera. */
export function retryAfter(value: string | null, now = Date.now()): number | undefined {
  if (value === null) return undefined
  const text = value.trim()
  if (/^\d+(\.\d+)?$/.test(text)) return seconds(text)
  if (!/[a-z]/i.test(text)) return undefined
  const at = Date.parse(text)
  if (Number.isNaN(at)) return undefined
  return Math.max(0, Math.round((at - now) / 1000))
}

/** Um número de segundos não negativo e finito; o resto é nenhum. */
function seconds(value: string | null): number | undefined {
  if (value === null || !/^\d+(\.\d+)?$/.test(value.trim())) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

/** Lê o corpo até `limit` bytes; passou disso, para de ler e lança `malformed`. */
async function readLimited(response: Response, limit: number): Promise<string> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > limit) {
    void response.body?.cancel().catch(() => {})
    throw new GroqError('malformed')
  }
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      void reader.cancel().catch(() => {})
      throw new GroqError('malformed')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}
