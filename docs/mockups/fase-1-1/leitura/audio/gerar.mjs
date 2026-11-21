/*
  Gera o áudio e os segmentos da mensagem de demonstração dos mock-ups (#68, #72).

    node docs/mockups/fase-1-1/leitura/audio/gerar.mjs

  Precisa de macOS (`say`, voz Luciana, pt-BR) e de ffmpeg/ffprobe no PATH.
  Cada linha de texto.txt vira um arquivo de voz; as pausas entram como silêncio
  entre eles. Assim o início e o fim de cada segmento são exatos, como os de um
  motor bem comportado. A velocidade da voz e as pausas antes do segmento marcado
  com @alvo são ajustadas para ele começar aos 14:07 (847 s), o caso de aceite.
  Saída: mensagem.m4a e ../mensagem.js (window.MENSAGEM).
*/
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const TARGET_S = 847
const RATE = 1
const SAMPLE_RATE = 22050
const DEFAULT_GAPS = [0.3, 0.45, 0.25, 0.4, 0.35]

function parse() {
  const lines = readFileSync(join(here, 'texto.txt'), 'utf8').split('\n')
  const segments = []
  let pause = null
  let target = false
  for (const raw of lines) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (line.startsWith('~')) {
      pause = Number(line.slice(1))
      continue
    }
    if (line === '@alvo') {
      target = true
      continue
    }
    const [spoken, written] = line.split(' | ')
    segments.push({
      spoken,
      text: written ?? spoken,
      pause: pause ?? DEFAULT_GAPS[segments.length % DEFAULT_GAPS.length],
      target,
    })
    pause = null
    target = false
  }
  segments[0].pause = 0.6
  return segments
}

function duration(file) {
  return Number(
    execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])
      .toString()
      .trim()
  )
}

function speak(segments, rate, dir) {
  return segments.map((segment, i) => {
    const aiff = join(dir, `v${i}.aiff`)
    const wav = join(dir, `v${i}.wav`)
    execFileSync('say', ['-v', 'Luciana', '-r', String(rate), '-o', aiff, segment.spoken])
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', aiff, '-ac', '1', '-ar', String(SAMPLE_RATE), wav])
    return { wav, seconds: duration(wav) }
  })
}

function silence(dir, seconds, i) {
  const file = join(dir, `s${i}.wav`)
  execFileSync('ffmpeg', [
    '-v', 'error', '-y', '-f', 'lavfi', '-i', `anullsrc=r=${SAMPLE_RATE}:cl=mono`,
    '-t', seconds.toFixed(3), file,
  ])
  return file
}

const segments = parse()
const targetIndex = segments.findIndex((one) => one.target)
const dir = mkdtempSync(join(tmpdir(), 'escriba-demo-'))
try {
  /* 1ª passada: mede a fala antes do alvo e acha a velocidade que o leva perto de 847 s. */
  let rate = 165
  let voices = speak(segments, rate, dir)
  const before = (list) => list.slice(0, targetIndex).reduce((sum, v) => sum + v.seconds, 0)
  const pauses = segments.slice(0, targetIndex + 1).reduce((sum, s) => sum + s.pause, 0)
  rate = Math.round((rate * before(voices)) / (TARGET_S - pauses * 1.05))
  rate = Math.min(185, Math.max(120, rate))
  voices = speak(segments, rate, dir)
  /* As pausas antes do alvo absorvem o resto, para ele cair em 847 s. */
  const factor = (TARGET_S - before(voices)) / pauses
  segments.slice(0, targetIndex + 1).forEach((one) => (one.pause *= factor))
  console.log(`pausas antes do alvo x${factor.toFixed(2)}`)

  const parts = []
  const out = []
  let cursor = 0
  segments.forEach((segment, i) => {
    parts.push(silence(dir, segment.pause * RATE, i))
    cursor += Math.round(segment.pause * SAMPLE_RATE) / SAMPLE_RATE
    const start = cursor
    parts.push(voices[i].wav)
    cursor += voices[i].seconds
    out.push({
      posicao: i,
      inicioMs: Math.round(start * 1000),
      fimMs: Math.round(cursor * 1000),
      texto: segment.text,
    })
  })
  parts.push(silence(dir, 2, 'fim'))

  const list = join(dir, 'lista.txt')
  writeFileSync(list, parts.map((file) => `file '${file}'`).join('\n'))
  execFileSync('ffmpeg', [
    '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list,
    '-ac', '1', '-c:a', 'aac', '-b:a', '32k', '-movflags', '+faststart', join(here, 'mensagem.m4a'),
  ])
  const total = Math.round(duration(join(here, 'mensagem.m4a')) * 1000)
  const data = { duracaoMs: total, segmentos: out }
  writeFileSync(
    join(here, '..', 'mensagem.js'),
    '/* Gerado por audio/gerar.mjs a partir de audio/texto.txt. Não editar à mão. */\n' +
      `window.MENSAGEM = ${JSON.stringify(data, null, 1)}\n`
  )
  const target = out[targetIndex]
  console.log(`velocidade ${rate}, ${out.length} segmentos, ${(total / 60000).toFixed(1)} min`)
  console.log(`alvo em ${(target.inicioMs / 1000).toFixed(1)} s: ${target.texto}`)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
