/*
 * `Content-Disposition: attachment` dos downloads (C17) e das exportações
 * (C25): nome em ASCII em `filename` e, para os acentos, em UTF-8 em
 * `filename*` (RFC 6266). Quem chama limpa o nome com a sua regra; aqui
 * ficam o tamanho e a montagem.
 */

/** Caracteres de cada nome. */
export const MAX_FILENAME = 120
/** Bytes do nome em UTF-8: o limite comum dos sistemas de arquivos. */
const MAX_FILENAME_BYTES = 255

/** Corta por caractere, sem partir um, até caber em `maxBytes` de UTF-8. */
export function fitUtf8(value: string, maxBytes: number): string {
  let bytes = 0
  let result = ''
  for (const char of value) {
    bytes += Buffer.byteLength(char)
    if (bytes > maxBytes) break
    result += char
  }
  return result
}

/** O nome UTF-8: `base` cortada para caber, com o `suffix` inteiro no fim. */
export function unicodeFilename(base: string, suffix: string): string {
  const room = MAX_FILENAME - [...suffix].length
  const cut = [...base].slice(0, room).join('')
  return fitUtf8(cut, MAX_FILENAME_BYTES - Buffer.byteLength(suffix)) + suffix
}

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  )
}

/** `ascii` não pode ter aspas, barra invertida nem quebra de linha: quem chama já limpou. */
export function attachment(ascii: string, unicode: string): string {
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeRfc5987(unicode)}`
}
