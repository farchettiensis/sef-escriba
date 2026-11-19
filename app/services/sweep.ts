import { DateTime } from 'luxon'
import Message from '#models/message'
import { discardStaleUploads } from '#services/uploads'

/*
|--------------------------------------------------------------------------
| Varredura periódica (C15, C18)
|--------------------------------------------------------------------------
|
| O worker roda de hora em hora (`app/jobs/sweep.ts`):
|
|   - `processando` sem progresso há 2 horas vira `falhou`, e "tentar de
|     novo" reaparece;
|   - `enviada` parada há 10 minutos volta para a fila. A fila deduplica pelo
|     id da mensagem: a que ainda tem job não ganha outro;
|   - envios em `enviando` há mais de um dia são descartados (`uploads:cleanup`).
|
*/

export const STUCK_AFTER = { hours: 2 }
export const REQUEUE_AFTER = { minutes: 10 }
export const TIMED_OUT = 'Tempo esgotado no processamento. Tente de novo.'

export type Enqueue = (messageId: string) => Promise<unknown>

export async function failStuck(now = DateTime.now()): Promise<number> {
  const rows = await Message.query()
    .where('status', 'processando')
    .whereNull('deleted_at')
    .where('updated_at', '<', now.minus(STUCK_AFTER).toJSDate())
    .update({ status: 'falhou', failureReason: TIMED_OUT, updatedAt: now })
  return Number(rows[0] ?? 0)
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

export async function sweep(enqueue: Enqueue, now = DateTime.now()) {
  const timedOut = await failStuck(now)
  const queue = await requeueWaiting(enqueue, now)
  const uploads = await discardStaleUploads(now)
  return {
    timedOut,
    requeued: queue.requeued,
    requeueFailed: queue.failed,
    discarded: uploads.discarded,
    discardFailed: uploads.failed,
  }
}
