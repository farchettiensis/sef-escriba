import { Exception } from '@adonisjs/core/exceptions'
import Message from '#models/message'
import type User from '#models/user'
import { UUID } from '#domain/ids'

/** Único escopo para consultas do acervo. Admin também alcança a lixeira. */
export function visibleMessages(user: User) {
  const query = Message.query()
  if (user.isDisabled) return query.whereRaw('false')
  if (user.role === 'admin') return query
  query.whereNull('messages.deleted_at')
  if (user.role === 'revisor') return query
  if (user.role === 'leitor') {
    return query.where('messages.status', 'aprovada').whereNotNull('messages.approved_version_id')
  }
  return query.whereRaw('false')
}

export async function findVisibleOrFail(user: User, id: string): Promise<Message> {
  if (UUID.test(id)) {
    const message = await visibleMessages(user).where('messages.id', id).first()
    if (message) return message
  }
  throw new Exception('Mensagem não encontrada', { status: 404, code: 'E_MESSAGE_NOT_FOUND' })
}
