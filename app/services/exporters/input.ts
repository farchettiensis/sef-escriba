import type { DateTime } from 'luxon'
import type { VersionSegment } from '#models/version'
import { paragraphs as groupParagraphs } from '#domain/paragraphs'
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
  /** Tempo no início de cada parágrafo. O SRT sempre marca cada trecho. */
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

/** Os mesmos parágrafos da leitura, sem linhas vazias e com o tempo do primeiro trecho. */
export function paragraphs(input: ExportInput): Array<{ startMs: number; text: string }> {
  const ordered = [...input.segments].sort((a, b) => a.position - b.position)
  return groupParagraphs(ordered)
    .map((group) => ({
      startMs: group[0].startMs,
      text: group
        .map((segment) => segment.text)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    }))
    .filter((paragraph) => paragraph.text.length > 0)
}
