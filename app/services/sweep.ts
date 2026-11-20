import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Message from '#models/message'
import { QUOTA_WAIT_LIMIT } from '#services/transcription'
import { discardStaleUploads } from '#services/uploads'

/*
|--------------------------------------------------------------------------
| Varredura periódica (C15, C18)
|--------------------------------------------------------------------------
|
| O worker roda de hora em hora (`app/jobs/sweep.ts`):
|
|   - `processando` sem progresso há 2 horas vira `falhou`, e "tentar de
|     novo" reaparece. A que aguarda a cota do dia da Groq (#41) não conta as
|     2 horas: vira `falhou` se ainda aguarda depois de 3 dias, contados do
|     início da primeira espera;
|   - `enviada` parada há 10 minutos volta para a fila. A fila deduplica pelo
|     id da mensagem: a que ainda tem job não ganha outro;
|   - a que aguarda a cota volta para a fila da transcrição quando o horário
|     previsto passa, na ordem de envio. Como a varredura roda de hora em
|     hora, volta até 1 hora depois de a cota zerar;
|   - envios em `enviando` há mais de um dia são descartados (`uploads:cleanup`).
|
*/

export const STUCK_AFTER = { hours: 2 }
export const REQUEUE_AFTER = { minutes: 10 }
export const TIMED_OUT = 'Tempo esgotado no processamento. Tente de novo.'
export const QUOTA_GAVE_UP =
  'O serviço de transcrição ficou sem cota por mais de 3 dias. Tente de novo mais tarde.'

/** Com `trx`, o job entra na transação de quem chama. */
export type Enqueue = (messageId: string, trx?: TransactionClientContract) => Promise<unknown>

/** O teto da espera pela cota, depois as 2 horas sem progresso. */
export async function failStuck(now = DateTime.now()) {
  const quotaGaveUp = await failQuotaWaits(now)
  const timedOut = await failTimedOut(now)
  return { timedOut, quotaGaveUp }
}

async function failTimedOut(now: DateTime): Promise<number> {
  const rows = await Message.query()
    .where('status', 'processando')
    .whereNull('deleted_at')
    .whereNull('quota_wait_until')
    .where('updated_at', '<', now.minus(STUCK_AFTER).toJSDate())
    .update({ status: 'falhou', failureReason: TIMED_OUT, updatedAt: now })
  return Number(rows[0] ?? 0)
}

/*
 * Só a que ainda aguarda. A que voltou para a fila está sendo transcrita, ou
 * nas tentativas da hora: as 2 horas valem para ela, e se a Groq a mandar
 * esperar de novo, a espera nova não passa do teto (`app/services/transcription.ts`).
 */
async function failQuotaWaits(now: DateTime): Promise<number> {
  const rows = await Message.query()
    .where('status', 'processando')
    .whereNull('deleted_at')
    .whereNotNull('quota_wait_until')
    .where('quota_wait_since', '<', now.minus(QUOTA_WAIT_LIMIT).toJSDate())
    .update({
      status: 'falhou',
      failureReason: QUOTA_GAVE_UP,
      quotaWaitUntil: null,
      updatedAt: now,
    })
  return Number(rows[0] ?? 0)
}

/**
 * Põe de volta na fila da transcrição as que aguardavam a cota e cujo horário
 * passou, na ordem de envio. Limpa a espera e enfileira na mesma transação: se
 * a fila falha, a mensagem continua aguardando e volta na próxima hora.
 */
export async function requeueQuotaWaits(
  enqueue: Enqueue,
  now = DateTime.now()
): Promise<{ requeued: number; failed: number }> {
  const due = await Message.query()
    .select('id')
    .where('status', 'processando')
    .whereNull('deleted_at')
    .where('quota_wait_until', '<=', now.toJSDate())
    .orderBy('created_at')
    .orderBy('id')
  let requeued = 0
  let failed = 0
  for (const message of due) {
    try {
      const taken = await db.transaction(async (trx) => {
        const rows = await Message.query({ client: trx })
          .where('id', message.id)
          .where('status', 'processando')
          .whereNull('deleted_at')
          .where('quota_wait_until', '<=', now.toJSDate())
          .update({ quotaWaitUntil: null, updatedAt: now })
        if (Number(rows[0] ?? 0) !== 1) return false
        await enqueue(message.id, trx)
        return true
      })
      if (taken) requeued++
    } catch (error) {
      /* Só o id e o tipo do erro (C23); a mensagem volta na próxima hora. */
      logger.warn(
        { messageId: message.id, error: error instanceof Error ? error.name : typeof error },
        'varredura não devolveu à fila a mensagem que aguardava a cota'
      )
      failed++
    }
  }
  return { requeued, failed }
}

/** Uma falha numa mensagem não para as outras; ela fica para a próxima hora. */
export async function requeueWaiting(
  enqueue: Enqueue,
  now = DateTime.now()
): Promise<{ requeued: number; failed: number }> {
  const waiting = await Message.query()
    .select('id')
    .where('status', 'enviada')
    .whereNull('deleted_at')
    .where('updated_at', '<', now.minus(REQUEUE_AFTER).toJSDate())
    .orderBy('updated_at')
  let failed = 0
  for (const message of waiting) {
    try {
      await enqueue(message.id)
    } catch {
      failed++
    }
  }
  return { requeued: waiting.length - failed, failed }
}

export async function sweep(
  enqueue: { prepare: Enqueue; transcribe: Enqueue },
  now = DateTime.now()
) {
  const { timedOut, quotaGaveUp } = await failStuck(now)
  const queue = await requeueWaiting(enqueue.prepare, now)
  const quota = await requeueQuotaWaits(enqueue.transcribe, now)
  const uploads = await discardStaleUploads(now)
  return {
    timedOut,
    quotaGaveUp,
    requeued: queue.requeued,
    requeueFailed: queue.failed,
    quotaRequeued: quota.requeued,
    quotaRequeueFailed: quota.failed,
    discarded: uploads.discarded,
    discardFailed: uploads.failed,
  }
}
