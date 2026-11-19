import { Job, exponentialBackoff } from '@adonisjs/queue'
import type { JobOptions } from '@adonisjs/queue/types'
import { knex } from '@adonisjs/queue/drivers/knex_adapter'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import logger from '@adonisjs/core/services/logger'
import { UUID } from '#domain/ids'
import { prepareAudio } from '#services/audio_preparation'
import { failMessage } from '#services/message_transition'

export type PrepareAudioPayload = { messageId: string }

/** Depois da última tentativa, o que a pessoa lê na mensagem. */
export const GAVE_UP = 'Não foi possível preparar o áudio. Tente de novo mais tarde.'

/**
 * Prepara o áudio de uma mensagem (C16, C18). Leva só o id; relê tudo do
 * banco. Três tentativas ao todo, com espera crescente; arquivo que não serve
 * não se repete (`app/services/audio_preparation.ts`).
 */
export default class PrepareAudio extends Job<PrepareAudioPayload> {
  static override options: JobOptions = {
    name: 'prepare_audio',
    maxRetries: 2,
    retry: { backoff: exponentialBackoff({ baseDelay: '30s', maxDelay: '5m', multiplier: 2 }) },
    /* Download, ffprobe (30 s) e ffmpeg (10 min) cabem; passou disso, outra tentativa. */
    timeout: '20m',
  }

  /**
   * Enfileira na transação de quem chama: o job só existe se ela confirmar.
   * O id da mensagem é a chave de deduplicação, então enfileirar de novo uma
   * mensagem que ainda tem job (a varredura faz isso) não cria outro.
   */
  static enqueue(messageId: string, trx?: TransactionClientContract) {
    const dispatch = PrepareAudio.dispatch({ messageId }).dedup({ id: messageId })
    return (trx ? dispatch.with(knex(trx.knexClient)) : dispatch).run()
  }

  async execute() {
    const { messageId } = this.payload
    if (typeof messageId !== 'string' || !UUID.test(messageId)) {
      logger.error('prepare_audio sem id de mensagem válido')
      return
    }
    const result = await prepareAudio(messageId, {
      retry: this.context.attempt > 1,
      signal: this.signal,
    })
    logger.info({ messageId, result }, 'prepare_audio')
  }

  /** Esgotou as tentativas: `falhou`, para "tentar de novo" aparecer. */
  async failed() {
    const { messageId } = this.payload
    if (typeof messageId === 'string' && UUID.test(messageId)) {
      await failMessage(messageId, 'processando', GAVE_UP)
    }
  }
}
