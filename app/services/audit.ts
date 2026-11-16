import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'

export type AuditInput = {
  action: string
  actorId?: string | null
  subjectType?: string
  subjectId?: string
  data?: Record<string, unknown>
}

/**
 * Registra uma ação relevante (docs/produto.md, "O domínio").
 *
 * Recebe a transação de quem chama, para que a mudança e o registro dela
 * entrem juntos ou não entrem.
 */
export async function audit(event: AuditInput, trx?: TransactionClientContract): Promise<void> {
  const client = trx ?? db
  await client.table('audit_events').insert({
    actor_id: event.actorId ?? null,
    action: event.action,
    subject_type: event.subjectType ?? null,
    subject_id: event.subjectId ?? null,
    data: JSON.stringify(event.data ?? {}),
  })
}
