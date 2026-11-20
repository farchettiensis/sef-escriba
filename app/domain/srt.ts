/*
 * Legenda SRT (Tarefa 11, C25): um bloco por trecho, numerado a partir de 1,
 * com `HH:MM:SS,mmm --> HH:MM:SS,mmm`. Linhas em CRLF, como os tocadores
 * esperam. Uma linha em branco encerra o bloco, então o texto não pode ter.
 */

type Timed = { position: number; startMs: number; endMs: number; text: string }

const pad = (value: number, size = 2) => String(value).padStart(size, '0')

/** 01:02:05,009 */
export function srtTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms))
  const hours = Math.floor(total / 3_600_000)
  const minutes = Math.floor((total % 3_600_000) / 60_000)
  const seconds = Math.floor((total % 60_000) / 1000)
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(total % 1000, 3)}`
}

function lines(text: string): string[] {
  return text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

export function toSrt(segments: readonly Timed[]): string {
  return [...segments]
    .sort((a, b) => a.position - b.position)
    .map((segment) => ({ segment, text: lines(segment.text) }))
    .filter(({ text }) => text.length > 0)
    .map(({ segment, text }, index) => {
      const end = Math.max(segment.startMs, segment.endMs)
      return [
        String(index + 1),
        `${srtTime(segment.startMs)} --> ${srtTime(end)}`,
        ...text,
        '',
      ].join('\r\n')
    })
    .join('\r\n')
}
