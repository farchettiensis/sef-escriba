import { createWriteStream } from 'node:fs'
import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import drive from '@adonisjs/drive/services/main'
import type { Disk } from '@adonisjs/drive'
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import type { S3DriverOptions } from '@adonisjs/drive/drivers/s3/types'
import type Message from '#models/message'
import { s3Options } from '#config/drive'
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

export type Inspection = { exists: false } | { exists: true; size: number; etag: string }

/** O original sumiu ou mudou desde a confirmação: não adianta tentar de novo. */
export class OriginalUnavailable extends Error {
  constructor(readonly reason: 'missing' | 'changed') {
    super(`original is ${reason}`)
  }
}

/**
 * Lê o objeto só se o ETag ainda for este, numa operação só. Lança
 * `OriginalUnavailable` quando ele sumiu ou mudou.
 */
export type ConditionalRead = (key: string, etag: string, signal?: AbortSignal) => Promise<Readable>

type S3Send = Pick<S3Client, 'send'>

/**
 * No S3, `GetObject` com `IfMatch`: o S3 confere o ETag e entrega o corpo na
 * mesma resposta, sem janela entre conferir e ler. O flydrive não repassa
 * `IfMatch`, então a leitura sai daqui, com o cliente do próprio SDK.
 */
export function s3ConditionalRead(client: () => S3Send, bucket: string): ConditionalRead {
  return async (key, etag, signal) => {
    try {
      const response = await client().send(
        new GetObjectCommand({ Bucket: bucket, Key: key, IfMatch: etag }),
        { abortSignal: signal }
      )
      return response.Body as Readable
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata
        ?.httpStatusCode
      if (status === 412) throw new OriginalUnavailable('changed')
      if (status === 404) throw new OriginalUnavailable('missing')
      throw error
    }
  }
}

/* Um cliente com a mesma configuração do disco (config/drive.ts). */
export function s3ClientFor(options: S3DriverOptions): S3Client {
  return 'client' in options ? options.client : new S3Client(options)
}

function messageKey(key: string): string {
  if (!isMessageKey(key)) throw new Error('not a message key')
  return key
}

export class AudioStorage {
  /**
   * `conditionalRead` só no S3. Sem ele (disco `fs`, desenvolvimento e testes,
   * ADR 0010), o ETag é conferido antes e depois da cópia.
   */
  constructor(
    private disk: () => Disk,
    private conditionalRead?: ConditionalRead
  ) {}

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

  /**
   * GET de 1 hora do convertido, para o player (C17). O convertido, não o
   * original: Opus num Ogg que o navegador toca, sem o que o envio trouxe.
   * Só depois da consulta de visibilidade (C13).
   */
  async playUrl(message: Pick<Message, 'convertedKey'>): Promise<string> {
    if (!message.convertedKey) throw new Error('message has no converted audio')
    const key = messageKey(message.convertedKey)
    return this.disk().getSignedUrl(key, {
      contentType: contentTypeOfKey(key),
      expiresIn: READ_EXPIRES_IN,
    })
  }

  /** O equivalente ao `HEAD` do S3: o objeto existe, e com que tamanho. */
  async inspect(key: string): Promise<Inspection> {
    messageKey(key)
    const disk = this.disk()
    try {
      const { contentLength, etag } = await disk.getMetaData(key)
      return { exists: true, size: contentLength, etag }
    } catch (error) {
      /* Uma chamada no caso comum; a segunda só separa "não existe" de erro. */
      if (!(await disk.exists(key))) return { exists: false }
      throw error
    }
  }

  /**
   * Copia o original para um arquivo local do worker, só se ele ainda for o
   * que a confirmação conferiu (C15): uma URL de PUT ainda válida pode ter
   * regravado o objeto depois. Lança `OriginalUnavailable` se ele sumiu ou mudou.
   */
  async downloadOriginal(
    key: string,
    etag: string,
    destination: string,
    signal?: AbortSignal
  ): Promise<void> {
    messageKey(key)
    if (this.conditionalRead) {
      const body = await this.conditionalRead(key, etag, signal)
      await pipeline(body, createWriteStream(destination), { signal })
      return
    }

    await this.#assertEtag(key, etag)
    await pipeline(await this.disk().getStream(key), createWriteStream(destination), { signal })
    await this.#assertEtag(key, etag)
  }

  /** Grava o áudio convertido; o original nunca é tocado (C16). */
  async saveConverted(key: string, source: string): Promise<void> {
    messageKey(key)
    await this.disk().copyFromFs(source, key, { contentType: contentTypeOfKey(key) })
  }

  /** O convertido inteiro em memória (até uns 15 MB), para mandar à transcrição. */
  async readConverted(key: string): Promise<Uint8Array<ArrayBuffer>> {
    messageKey(key)
    /* Uma cópia num ArrayBuffer próprio, como o `Blob` do fetch pede. */
    return new Uint8Array(await this.disk().getBytes(key))
  }

  async #assertEtag(key: string, etag: string): Promise<void> {
    const inspection = await this.inspect(key)
    if (!inspection.exists) throw new OriginalUnavailable('missing')
    if (inspection.etag !== etag) throw new OriginalUnavailable('changed')
  }
}

/* O cliente do S3 só nasce na primeira leitura condicional, que só o worker faz. */
function conditionalReadFor(options: S3DriverOptions | undefined) {
  if (!options) return undefined
  let client: S3Client | undefined
  return s3ConditionalRead(() => (client ??= s3ClientFor(options)), options.bucket)
}

const audioStorage = new AudioStorage(() => drive.use(), conditionalReadFor(s3Options))
export default audioStorage
