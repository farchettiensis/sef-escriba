import type { DateTime } from 'luxon'
import type { VersionSegment } from '#models/version'
import { longDate } from '#services/format'

/*
|--------------------------------------------------------------------------
| Exportação (Tarefa 11, C25)
|--------------------------------------------------------------------------
|
| O que os exportadores recebem: o texto já escolhido pela consulta de
| visibilidade (C13), nunca a mensagem inteira. Gerado na hora, sem
| guardar no S3.
|
*/

export type ExportInput = {
  title: string
  /** A data da reunião, só data. */
  day: DateTime
  /** O rascunho, não a versão aprovada: o cabeçalho diz. */
  draft: boolean
  /** Cada trecho começa pelo seu tempo. O SRT tem sempre. */
  timestamps: boolean
  segments: readonly VersionSegment[]
}

export const DRAFT_NOTICE = 'Rascunho, ainda não aprovado.'

/** Título, data por extenso e, no rascunho, o aviso. */
export function headerLines(input: ExportInput): string[] {
  const lines = [input.title.trim() || 'Mensagem', longDate(input.day)]
  if (input.draft) lines.push(DRAFT_NOTICE)
  return lines
}

/** Os trechos com texto, na ordem; as quebras de linha de dentro viram espaço. */
export function paragraphs(input: ExportInput): Array<{ startMs: number; text: string }> {
  return [...input.segments]
    .sort((a, b) => a.position - b.position)
    .map((segment) => ({
      startMs: segment.startMs,
      text: segment.text.replace(/\s+/g, ' ').trim(),
    }))
    .filter((segment) => segment.text.length > 0)
}
