import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DateTime } from 'luxon'
import logger from '@adonisjs/core/services/logger'
import Message from '#models/message'
import { convertedKey } from '#domain/audio_formats'
import audioStorage, { OriginalUnavailable, type AudioStorage } from '#services/audio_storage'
import { AudioRejected, convert, probe } from '#services/ffmpeg'
import { failMessage, transition } from '#services/message_transition'

/*
|--------------------------------------------------------------------------
| Preparo do áudio (C15, C16, C18)
|--------------------------------------------------------------------------
|
| `enviada → processando`; baixa o original, se ainda for o confirmado, para
| uma pasta temporária só deste job; ffprobe e ffmpeg; grava o convertido e a
| duração. A pasta some ao fim, com sucesso ou falha.
|
| Arquivo que não serve vira `falhou` com o motivo, e o job termina: tentar de
| novo não muda o arquivo. Qualquer outro erro (rede, S3, banco) é lançado,
| para a fila tentar de novo (até 3 vezes).
|
*/

export const UNAVAILABLE = {
  missing: 'O arquivo enviado não foi encontrado.',
  changed: 'O arquivo enviado mudou depois da confirmação. Envie de novo.',
  /* Confirmado antes de o ETag ser guardado: não há como saber se é o mesmo. */
  unverified: 'Não foi possível conferir o arquivo enviado. Envie de novo.',
} as const

/** A pasta de cada job, em `os.tmpdir()`; some ao fim (C16). */
export const TEMP_PREFIX = 'escriba-preparo-'

export type Preparation = 'prepared' | 'failed' | 'skipped'

type Options = {
  /** Outra tentativa do mesmo job: a mensagem já pode estar em `processando`. */
  retry?: boolean
  signal?: AbortSignal
  storage?: AudioStorage
}

/**
 * Pega a mensagem para este job: `enviada → processando` por atualização
 * condicional. Numa nova tentativa, aceita a que o próprio job já pegou e
 * ainda não tem convertido. Fora disso, outro job ou alguém já cuidou dela.
 */
async function claim(messageId: string, retry: boolean): Promise<Message | null> {
  const message = await Message.query().where('id', messageId).whereNull('deleted_at').first()
  if (!message) return null
  if (message.status === 'enviada') {
    try {
      await transition(message, 'enviada', 'processando')
    } catch {
      return null
    }
    return message
  }
  if (retry && message.status === 'processando' && message.convertedKey === null) return message
  return null
}

export async function prepareAudio(messageId: string, options: Options = {}): Promise<Preparation> {
  const storage = options.storage ?? audioStorage
  const message = await claim(messageId, options.retry ?? false)
  if (!message) return 'skipped'

  const directory = await mkdtemp(join(tmpdir(), TEMP_PREFIX))
  try {
    if (!message.originalEtag) throw new AudioRejected(UNAVAILABLE.unverified)
    const original = join(directory, 'original')
    const converted = join(directory, 'convertido.ogg')

    await storage.downloadOriginal(message.originalKey, message.originalEtag, original)
    const { demuxer, durationMs } = await probe(original, options.signal)
    await convert(original, converted, demuxer, options.signal)

    const key = convertedKey(message.id)
    await storage.saveConverted(key, converted)

    /* Só enquanto ainda está em `processando`: a varredura ou a lixeira podem ter chegado antes. */
    await Message.query()
      .where('id', message.id)
      .where('status', 'processando')
      .whereNull('deleted_at')
      .update({ convertedKey: key, durationMs, updatedAt: DateTime.now() })
    return 'prepared'
  } catch (error) {
    const reason =
      error instanceof AudioRejected
        ? error.reason
        : error instanceof OriginalUnavailable
          ? UNAVAILABLE[error.reason]
          : null
    if (reason === null) throw error
    logger.info({ messageId: message.id }, 'áudio recusado no preparo')
    await failMessage(message.id, 'processando', reason)
    return 'failed'
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
