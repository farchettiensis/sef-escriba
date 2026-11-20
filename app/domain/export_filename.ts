import { MAX_FILENAME, attachment, unicodeFilename } from '#domain/content_disposition'

/*
 * C25 em docs/threat-model.md: o nome do arquivo exportado é
 * `AAAA-MM-DD titulo.ext`, só com letras, números, espaço, ponto e hífen; o
 * resto vira `_`. Mais estrito que o nome do áudio (C17): sem barra, aspas,
 * ponto e vírgula ou quebra de linha, o título não vira caminho nem fecha o
 * cabeçalho.
 */

export type ExportFormat = 'txt' | 'docx' | 'srt'

const NOT_ALLOWED = /[^\p{L}\p{N} .-]/gu
const NOT_ASCII_ALLOWED = /[^A-Za-z0-9 .-]/g

/** `day` é a data da reunião em ISO (`2026-11-11`). */
export function exportFilename(
  day: string,
  title: string,
  format: ExportFormat,
  options: { draft?: boolean } = {}
): { ascii: string; unicode: string } {
  const name = title.trim() || 'mensagem'
  const suffix = `${options.draft ? ' - rascunho' : ''}.${format}`

  /* Em NFC, o acento fica junto da letra; um acento solto, ou um controle de direção, vira `_`. */
  const unicode = unicodeFilename(
    `${day} ${name.normalize('NFC').replace(NOT_ALLOWED, '_')}`,
    suffix
  )
  /*
   * NFKD tira os acentos, mas também transforma `＂` em `"` e `／` em `/`:
   * limpa depois de normalizar, ou um nome fecharia as aspas.
   */
  const plain = name.normalize('NFKD').replace(/\p{M}/gu, '').replace(NOT_ASCII_ALLOWED, '_')
  const ascii = `${day} ${plain}`.slice(0, MAX_FILENAME - suffix.length) + suffix

  return { ascii, unicode }
}

export function exportDisposition(
  day: string,
  title: string,
  format: ExportFormat,
  options: { draft?: boolean } = {}
): string {
  const { ascii, unicode } = exportFilename(day, title, format, options)
  return attachment(ascii, unicode)
}
