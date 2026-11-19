import { Job, exponentialBackoff } from '@adonisjs/queue'
import type { JobOptions } from '@adonisjs/queue/types'
import { knex } from '@adonisjs/queue/drivers/knex_adapter'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import logger from '@adonisjs/core/services/logger'
import { UUID } from '#domain/ids'
import { transcribe } from '#services/transcription'
import { failMessage } from '#services/message_transition'

export type TranscribePayload = { messageId: string }

/** Depois da última tentativa, o que a pessoa lê na mensagem. */
export const GAVE_UP =
  'O serviço de transcrição não respondeu, nem depois de 3 tentativas. Tente de novo daqui a pouco.'

/**
 * Transcreve uma mensagem já preparada (B7, C18, C21). Leva só o id; relê
 * tudo do banco. Três tentativas ao todo, com espera crescente; recusa da
 * Groq que não muda se repetida não se repete (`app/services/transcription.ts`).
 */
export default class Transcribe extends Job<TranscribePayload> {
  static override options: JobOptions = {
    name: 'transcribe',
    maxRetries: 2,
    /* Um 429 da Groq pede espera; a primeira nova tentativa vem depois de um minuto. */
    retry: { backoff: exponentialBackoff({ baseDelay: '1m', maxDelay: '10m', multiplier: 2 }) },
    /* A chamada tem 5 minutos (groq_client.ts); o resto é ler o convertido e gravar. */
    timeout: '10m',
  }

  /** Na transação de quem chama, deduplicado pelo id da mensagem, como `PrepareAudio.enqueue`. */
  static enqueue(messageId: string, trx?: TransactionClientContract) {
    const dispatch = Transcribe.dispatch({ messageId }).dedup({ id: messageId })
    return (trx ? dispatch.with(knex(trx.knexClient)) : dispatch).run()
  }

  async execute() {
    const { messageId } = this.payload
    if (typeof messageId !== 'string' || !UUID.test(messageId)) {
      logger.error('transcribe sem id de mensagem válido')
      return
    }
    const result = await transcribe(messageId, { signal: this.signal })
    logger.info({ messageId, result }, 'transcribe')
  }

  /** Esgotou as tentativas: `falhou`, para "tentar de novo" aparecer. */
  async failed() {
    const { messageId } = this.payload
    if (typeof messageId === 'string' && UUID.test(messageId)) {
      await failMessage(messageId, 'processando', GAVE_UP)
    }
  }
}
