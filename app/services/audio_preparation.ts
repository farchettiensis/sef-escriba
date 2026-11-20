import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import Message from '#models/message'
import Transcribe from '#jobs/transcribe'
import { convertedKey } from '#domain/audio_formats'
import audioStorage, { OriginalUnavailable, type AudioStorage } from '#services/audio_storage'
import { AudioRejected, convert, probe, probeConverted } from '#services/ffmpeg'
import {
  MessageTransitionConflict,
  failMessage,
  transition,
  updateIfStatus,
} from '#services/message_transition'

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
  signal?: AbortSignal
  storage?: AudioStorage
}

/**
 * Pega a mensagem para este job: `enviada → processando` por atualização
 * condicional. Também aceita a que já está em `processando` sem convertido:
 * é este mesmo job, numa nova tentativa ou recuperado depois de o worker cair.
 * A fila deduplica pelo id da mensagem, e a varredura só enfileira de novo
 * `enviada`, então não há outro job para a mesma mensagem. Fora disso, alguém
 * já cuidou dela.
 */
async function claim(messageId: string): Promise<Message | null> {
  const message = await Message.query().where('id', messageId).whereNull('deleted_at').first()
  if (!message) return null
  if (message.status === 'enviada') {
    try {
      await transition(message, 'enviada', 'processando')
    } catch (error) {
      /* Outro chegou antes; erro do banco sobe, para a fila tentar de novo. */
      if (error instanceof MessageTransitionConflict) return null
      throw error
    }
    return message
  }
  if (message.status === 'processando' && message.convertedKey === null) return message
  return null
}

export async function prepareAudio(messageId: string, options: Options = {}): Promise<Preparation> {
  const storage = options.storage ?? audioStorage
  const message = await claim(messageId)
  if (!message) return 'skipped'

  const directory = await mkdtemp(join(tmpdir(), TEMP_PREFIX))
  try {
    if (!message.originalEtag) throw new AudioRejected(UNAVAILABLE.unverified)
    const original = join(directory, 'original')
    const converted = join(directory, 'convertido.ogg')

    await storage.downloadOriginal(
      message.originalKey,
      message.originalEtag,
      original,
      options.signal
    )
    const { demuxer } = await probe(original, options.signal)
    await convert(original, converted, demuxer, options.signal)
    /*
     * A duração que vale é a do convertido, um arquivo nosso: o cabeçalho do
     * original pode mentir, e a conversão corta um pouco depois do limite.
     */
    const { durationMs } = await probeConverted(converted, options.signal)

    const key = convertedKey(message.id)

    /*
     * Só enquanto ainda está em `processando`: a varredura ou a lixeira podem
     * ter chegado antes. A transcrição entra na fila na mesma transação: sem
     * convertido gravado, não há job; com ele, há.
     */
    const written = await db.transaction(async (trx) => {
      // Serializa com a lixeira e a exclusão definitiva antes de gravar no S3.
      // Se a exclusão confirmou primeiro, nem recria o objeto.
      const current = await Message.query({ client: trx })
        .where('id', message.id)
        .whereNull('deleted_at')
        .where('status', 'processando')
        .forUpdate()
        .first()
      if (!current) return false
      await storage.saveConverted(key, converted)
      const updated = await updateIfStatus(
        message.id,
        'processando',
        { convertedKey: key, durationMs },
        trx
      )
      if (updated) await Transcribe.enqueue(message.id, trx)
      return updated
    })
    return written ? 'prepared' : 'skipped'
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
