import { Exception } from '@adonisjs/core/exceptions'
import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Message from '#models/message'
import { canTransition, type MessageStatus } from '#domain/message_status'

export class MessageTransitionConflict extends Exception {
  constructor() {
    super('O estado da mensagem mudou. Recarregue e tente novamente.', {
      status: 409,
      code: 'E_MESSAGE_TRANSITION_CONFLICT',
    })
  }
}

/** Compare-and-swap no banco, inclusive quando a instância em memória ficou velha. */
export async function transition(
  message: Message,
  from: MessageStatus,
  to: MessageStatus
): Promise<void> {
  if (!canTransition(from, to)) {
    throw new Exception('Transição de mensagem inválida', {
      status: 409,
      code: 'E_INVALID_MESSAGE_TRANSITION',
    })
  }
  const updatedAt = DateTime.now()
  const rows = await Message.query({ client: message.$trx })
    .where('id', message.id)
    .where('status', from)
    .whereNull('deleted_at')
    .update({ status: to, updatedAt })
  if (rows[0] !== 1) throw new MessageTransitionConflict()
  message.status = to
  message.updatedAt = updatedAt
  // Evita que um save posterior repita a escrita condicional como UPDATE incondicional.
  message.$original.status = to
  message.$original.updatedAt = updatedAt
}

type JobChanges = Partial<{
  status: MessageStatus
  failureReason: string | null
  convertedKey: string | null
  durationMs: number | null
  quotaWaitUntil: DateTime | null
  quotaWaitSince: DateTime | null
}>

/**
 * A escrita de um job (C18): só se a mensagem ainda estiver em `status` e
 * fora da lixeira. Devolve se pegou a linha; zero linhas não é erro aqui:
 * quem chega atrasado (job velho, varredura) só não escreve. Com `trx`, a
 * escrita entra na transação de quem chama.
 */
export async function updateIfStatus(
  messageId: string,
  status: MessageStatus,
  changes: JobChanges,
  trx?: TransactionClientContract
): Promise<boolean> {
  if (changes.status !== undefined && !canTransition(status, changes.status)) {
    throw new Error(`cannot move a message from ${status} to ${changes.status}`)
  }
  const rows = await Message.query({ client: trx })
    .where('id', messageId)
    .where('status', status)
    .whereNull('deleted_at')
    .update({ ...changes, updatedAt: DateTime.now() })
  return Number(rows[0]) === 1
}

/** Leva a mensagem a `falhou` com o motivo, só se ela ainda estiver em `from`. */
export function failMessage(messageId: string, from: MessageStatus, reason: string) {
  return updateIfStatus(messageId, from, { status: 'falhou', failureReason: reason })
}
