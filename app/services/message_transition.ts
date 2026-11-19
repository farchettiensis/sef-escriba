import { Exception } from '@adonisjs/core/exceptions'
import { DateTime } from 'luxon'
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

/**
 * Leva a mensagem a `falhou` com o motivo, só se ela ainda estiver em `from`
 * (C18). Devolve se pegou a linha; zero linhas não é erro aqui: quem chega
 * atrasado (job velho, varredura) só não escreve.
 */
export async function failMessage(
  messageId: string,
  from: MessageStatus,
  reason: string
): Promise<boolean> {
  if (!canTransition(from, 'falhou')) throw new Error(`cannot fail a message in ${from}`)
  const rows = await Message.query()
    .where('id', messageId)
    .where('status', from)
    .whereNull('deleted_at')
    .update({ status: 'falhou', failureReason: reason, updatedAt: DateTime.now() })
  return rows[0] === 1
}
