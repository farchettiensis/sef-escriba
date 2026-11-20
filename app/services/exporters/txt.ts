import { clock } from '#services/format'
import { type ExportInput, headerLines, paragraphs } from '#services/exporters/input'

/** Texto puro em CRLF, que abre igual no Bloco de Notas e no resto. */
export function exportTxt(input: ExportInput): string {
  const body = paragraphs(input).map(({ startMs, text }) =>
    input.timestamps ? `[${clock(startMs)}] ${text}` : text
  )
  return [...headerLines(input), '', ...body.flatMap((line) => [line, ''])].join('\r\n')
}
