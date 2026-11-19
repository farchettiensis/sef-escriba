import type User from '#models/user'
import type { Role } from '#models/user'

export const MESSAGE_ACTIONS = [
  'enviar',
  'editar',
  'concluir_edicao',
  'aprovar',
  'exportar_rascunho',
  'renomear',
  'excluir',
  'restaurar',
  'excluir_de_vez',
  'baixar_audio',
  'reprocessar',
] as const
export type MessageAction = (typeof MESSAGE_ACTIONS)[number]

const rolesByAction: Record<MessageAction, readonly Role[]> = {
  enviar: ['admin', 'revisor'],
  editar: ['admin', 'revisor'],
  concluir_edicao: ['admin', 'revisor'],
  aprovar: ['admin', 'revisor'],
  exportar_rascunho: ['admin', 'revisor'],
  renomear: ['admin', 'revisor'],
  excluir: ['admin', 'revisor'],
  restaurar: ['admin'],
  excluir_de_vez: ['admin'],
  baixar_audio: ['admin', 'revisor', 'leitor'],
  reprocessar: ['admin', 'revisor'],
}

/** Autoriza a ação; o objeto ainda precisa passar por visibleMessages (C13). */
export function canPerformMessageAction(user: User, action: MessageAction): boolean {
  return !user.isDisabled && (rolesByAction[action]?.includes(user.role) ?? false)
}
