import { UUID } from '#domain/ids'

/*
 * C15 e C17 em docs/threat-model.md. A lista de formatos aceitos e o tipo de
 * cada um. O tipo de uma resposta vem desta tabela, pela extensão da chave;
 * nunca do que o navegador declarou.
 */
export const AUDIO_FORMATS = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
} as const

export type AudioExtension = keyof typeof AUDIO_FORMATS

/** Tamanho máximo de um envio (C15, C22). */
export const MAX_AUDIO_BYTES = 100 * 1024 * 1024

const EXTENSIONS = Object.keys(AUDIO_FORMATS) as AudioExtension[]

function isAudioExtension(value: string): value is AudioExtension {
  return (EXTENSIONS as string[]).includes(value)
}

/** A extensão de um nome de arquivo, se estiver na lista; senão `null`. */
export function audioExtension(filename: string): AudioExtension | null {
  const dot = filename.lastIndexOf('.')
  if (dot <= 0) return null
  const extension = filename.slice(dot + 1).toLowerCase()
  return isAudioExtension(extension) ? extension : null
}

/**
 * A chave do original de uma mensagem. O servidor a monta pelo id; o nome do
 * arquivo enviado é só metadado e nunca entra numa chave.
 */
export function originalKey(messageId: string, extension: AudioExtension): string {
  if (!UUID.test(messageId)) throw new Error('message id is not a UUID')
  if (!isAudioExtension(extension)) throw new Error('extension is not in the list')
  return `mensagens/${messageId.toLowerCase()}/original.${extension}`
}

/** A chave do áudio convertido pelo worker (C16): outro objeto, o original fica intacto. */
export function convertedKey(messageId: string): string {
  if (!UUID.test(messageId)) throw new Error('message id is not a UUID')
  return `mensagens/${messageId.toLowerCase()}/convertido.ogg`
}

const KEY = new RegExp(`^mensagens/${UUID.source.slice(1, -1)}/[a-z]+\\.(${EXTENSIONS.join('|')})$`)

/** `mensagens/<uuid>/<nome>.<extensão da lista>`, em minúsculas, e nada mais. */
export function isMessageKey(key: string): boolean {
  return KEY.test(key)
}

export function extensionOfKey(key: string): AudioExtension {
  const match = KEY.exec(key)
  if (!match) throw new Error('not a message key')
  return match[1] as AudioExtension
}

export function contentTypeOfKey(key: string): string {
  return AUDIO_FORMATS[extensionOfKey(key)]
}

const MAX_FILENAME = 120

/*
 * Aspas, barra invertida, barra, ponto e vírgula e caracteres de controle
 * quebram o cabeçalho ou viram caminho; todos viram `_`.
 */
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001f\u007f"\\/;]/g

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  )
}

/**
 * `Content-Disposition` de download (C17): `attachment`, com o nome limpo em
 * ASCII e, para os acentos, em UTF-8 (RFC 6266). A extensão é sempre a da
 * chave, para o arquivo baixado abrir como áudio.
 */
export function downloadDisposition(filename: string, extension: AudioExtension): string {
  let base = filename.replace(UNSAFE, '_').trim()
  if (base.toLowerCase().endsWith(`.${extension}`)) {
    base = base.slice(0, -(extension.length + 1))
  }
  base = base.trim() || 'mensagem'

  const suffix = filename.trim().toLowerCase().endsWith(`.${extension}`)
    ? filename.trim().slice(-(extension.length + 1))
    : `.${extension}`
  const room = MAX_FILENAME - suffix.length
  const unicode = [...base].slice(0, room).join('') + suffix
  /*
   * NFKD tira os acentos, mas também transforma `＂` em `"` e `／` em `/`:
   * limpa de novo depois de normalizar, ou um nome fecharia as aspas.
   */
  const ascii =
    base
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .replace(UNSAFE, '_')
      .replace(/[^ -~]/g, '_')
      .slice(0, room) + suffix

  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeRfc5987(unicode)}`
}
