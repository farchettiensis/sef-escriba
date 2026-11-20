import { Exception } from '@adonisjs/core/exceptions'
import Message from '#models/message'
import type User from '#models/user'
import { UUID } from '#domain/ids'

export type VisibilityOptions = { trash?: boolean }

/**
 * Único escopo para consultas do acervo. Sem `trash`, ninguém vê excluídas; com `trash`, só admin vê a
 * lixeira, e só ela. Leitor vê o que tem versão aprovada, inclusive o que voltou para revisão.
 */
export function visibleMessages(user: User, { trash = false }: VisibilityOptions = {}) {
  const query = Message.query()
  if (user.isDisabled) return query.whereRaw('false')
  if (trash) {
    return user.role === 'admin'
      ? query.whereNotNull('messages.deleted_at')
      : query.whereRaw('false')
  }
  query.whereNull('messages.deleted_at')
  if (user.role === 'admin' || user.role === 'revisor') return query
  if (user.role === 'leitor') return query.whereNotNull('messages.approved_version_id')
  return query.whereRaw('false')
}

/** O 404 de toda mensagem que a pessoa não vê, não existe ou não pode receber assim (C13). */
export function messageNotFound(): Exception {
  return new Exception('Mensagem não encontrada', { status: 404, code: 'E_MESSAGE_NOT_FOUND' })
}

export async function findVisibleOrFail(
  user: User,
  id: string,
  options: VisibilityOptions = {}
): Promise<Message> {
  if (UUID.test(id)) {
    const message = await visibleMessages(user, options).where('messages.id', id).first()
    if (message) return message
  }
  throw messageNotFound()
}
