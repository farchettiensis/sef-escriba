import drive from '@adonisjs/drive/services/main'
import type { Disk } from '@adonisjs/drive'
import type Message from '#models/message'
import {
  MAX_AUDIO_BYTES,
  contentTypeOfKey,
  downloadDisposition,
  extensionOfKey,
  isMessageKey,
} from '#domain/audio_formats'

/*
|--------------------------------------------------------------------------
| URLs assinadas dos áudios (C15, C17)
|--------------------------------------------------------------------------
|
| Pede as URLs sempre ao Drive, sem saber se o disco é o S3 ou o local
| (ADR 0010). O tipo vem da tabela do servidor pela extensão da chave. A URL
| devolvida não se guarda nem vai para log (C23).
|
*/

export const UPLOAD_EXPIRES_IN = '15 mins'
export const READ_EXPIRES_IN = '1 hour'

type Stored = Pick<Message, 'originalKey' | 'originalFilename' | 'sizeBytes'>

export type Inspection = { exists: false } | { exists: true; size: number }

function messageKey(key: string): string {
  if (!isMessageKey(key)) throw new Error('not a message key')
  return key
}

export class AudioStorage {
  constructor(private disk: () => Disk) {}

  /**
   * PUT de 15 minutos para a chave do original, com o tipo da tabela e o
   * tamanho declarado assinados: o S3 (ou a rota local) recusa outro.
   */
  async uploadUrl(message: Stored): Promise<string> {
    const key = messageKey(message.originalKey)
    const size = message.sizeBytes
    if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_AUDIO_BYTES) {
      throw new Error('declared size is out of bounds')
    }
    return this.disk().getSignedUploadUrl(key, {
      contentType: contentTypeOfKey(key),
      ContentLength: size,
      expiresIn: UPLOAD_EXPIRES_IN,
    })
  }

  /**
   * GET de 1 hora. Só depois da consulta de visibilidade (C13): quem chama
   * já decidiu que a pessoa pode ouvir esta mensagem.
   */
  async readUrl(message: Stored, options: { download?: boolean } = {}): Promise<string> {
    const key = messageKey(message.originalKey)
    return this.disk().getSignedUrl(key, {
      contentType: contentTypeOfKey(key),
      contentDisposition: options.download
        ? downloadDisposition(message.originalFilename, extensionOfKey(key))
        : undefined,
      expiresIn: READ_EXPIRES_IN,
    })
  }

  /** O equivalente ao `HEAD` do S3: o objeto existe, e com que tamanho. */
  async inspect(key: string): Promise<Inspection> {
    messageKey(key)
    const disk = this.disk()
    try {
      const { contentLength } = await disk.getMetaData(key)
      return { exists: true, size: contentLength }
    } catch (error) {
      /* Uma chamada no caso comum; a segunda só separa "não existe" de erro. */
      if (!(await disk.exists(key))) return { exists: false }
      throw error
    }
  }
}

const audioStorage = new AudioStorage(() => drive.use())
export default audioStorage
