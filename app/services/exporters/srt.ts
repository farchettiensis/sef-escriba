import { toSrt } from '#domain/srt'
import type { ExportInput } from '#services/exporters/input'

/** Legenda: sem cabeçalho, que viraria uma legenda na tela; os tempos vêm sempre. */
export function exportSrt(input: ExportInput): string {
  return toSrt(input.segments)
}
