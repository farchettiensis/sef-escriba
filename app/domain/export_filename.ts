/*
 * C25 em docs/threat-model.md: o nome do arquivo exportado é
 * `AAAA-MM-DD titulo.ext`, só com letras, números, espaço, ponto e hífen; o
 * resto vira `_`. Sem barra, aspas, ponto e vírgula ou quebra de linha, o
 * título não vira caminho nem fecha o cabeçalho. Vai em ASCII em `filename`
 * e, para os acentos, em UTF-8 em `filename*` (RFC 6266).
 */

export type ExportFormat = 'txt' | 'docx' | 'srt'

const MAX_FILENAME = 120

const NOT_ALLOWED = /[^\p{L}\p{N} .-]/gu
const NOT_ASCII_ALLOWED = /[^A-Za-z0-9 .-]/g

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  )
}

/** `day` é a data da reunião em ISO (`2026-11-11`). */
export function exportFilename(
  day: string,
  title: string,
  format: ExportFormat,
  options: { draft?: boolean } = {}
): { ascii: string; unicode: string } {
  const name = title.trim() || 'mensagem'
  const suffix = `${options.draft ? ' - rascunho' : ''}.${format}`
  const room = MAX_FILENAME - day.length - 1 - suffix.length

  /* Em NFC, o acento fica junto da letra; um acento solto, ou um controle de direção, vira `_`. */
  const unicode = [...name.normalize('NFC').replace(NOT_ALLOWED, '_')].slice(0, room).join('')
  /*
   * NFKD tira os acentos, mas também transforma `＂` em `"` e `／` em `/`:
   * limpa depois de normalizar, ou um nome fecharia as aspas.
   */
  const ascii = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(NOT_ASCII_ALLOWED, '_')
    .slice(0, room)

  return { ascii: `${day} ${ascii}${suffix}`, unicode: `${day} ${unicode}${suffix}` }
}

export function exportDisposition(
  day: string,
  title: string,
  format: ExportFormat,
  options: { draft?: boolean } = {}
): string {
  const { ascii, unicode } = exportFilename(day, title, format, options)
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeRfc5987(unicode)}`
}
