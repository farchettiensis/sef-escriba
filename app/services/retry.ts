import db from '@adonisjs/lucid/services/db'
import type User from '#models/user'
import PrepareAudio from '#jobs/prepare_audio'
import { audit } from '#services/audit'
import { today } from '#services/uploads'

/*
|--------------------------------------------------------------------------
| "Tentar de novo" (C10, C18, C22)
|--------------------------------------------------------------------------
|
| Leva a mensagem de `falhou` de volta a `enviada` e enfileira o preparo,
| que refaz tudo a partir do original. A transcrição que a Groq já devolveu
| fica guardada e é reaproveitada: tentar de novo não paga a Groq duas vezes
| pelo mesmo áudio.
|
| Até 5 vezes por mensagem por dia (em America/Sao_Paulo). A contagem e a
| transição são um único UPDATE condicional: dois cliques ao mesmo tempo não
| passam do limite nem tiram a mensagem de `falhou` duas vezes.
|
*/

export const RETRIES_PER_DAY = 5

export type Retry =
  { ok: true; attemptsToday: number } | { ok: false; reason: 'limit' | 'conflict' }

/**
 * Quem chama já conferiu a ação (`reprocessar`) e a visibilidade da
 * mensagem (C13).
 */
export async function retryMessage(user: User, messageId: string): Promise<Retry> {
  const day = today()
  return db.transaction(async (trx) => {
    const rows: Array<{ attempts_today: number }> = await trx
      .from('messages')
      .where('id', messageId)
      .where('status', 'falhou')
      .whereNull('deleted_at')
      .where((query) =>
        query
          .whereNull('attempts_on')
          .orWhereNot('attempts_on', day)
          .orWhere('attempts_today', '<', RETRIES_PER_DAY)
      )
      .update(
        {
          status: 'enviada',
          failure_reason: null,
          /* O preparo pega `enviada` e refaz o convertido. */
          converted_key: null,
          duration_ms: null,
          /* Sai da espera pela cota do dia, se estava nela (#41). */
          quota_wait_until: null,
          quota_wait_since: null,
          attempts_today: trx.knexRawQuery(
            'CASE WHEN attempts_on = ? THEN attempts_today + 1 ELSE 1 END',
            [day]
          ),
          attempts_on: day,
          updated_at: new Date(),
        },
        ['attempts_today']
      )

    if (rows.length === 0) {
      const current = await trx
        .from('messages')
        .where('id', messageId)
        .whereNull('deleted_at')
        .select('status')
        .first()
      return { ok: false, reason: current?.status === 'falhou' ? 'limit' : 'conflict' }
    }

    const attemptsToday = rows[0].attempts_today
    await audit(
      {
        action: 'message_retried',
        actorId: user.id,
        subjectType: 'message',
        subjectId: messageId,
        data: { attemptsToday },
      },
      trx
    )
    await PrepareAudio.enqueue(messageId, trx)
    return { ok: true, attemptsToday }
  })
}
