import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import User, { ROLES } from '#models/user'
import { canPerformMessageAction, MESSAGE_ACTIONS } from '#domain/permissions'

const allowed = {
  admin: [...MESSAGE_ACTIONS],
  revisor: [
    'enviar',
    'editar',
    'concluir_edicao',
    'aprovar',
    'exportar_rascunho',
    'renomear',
    'excluir',
    'baixar_audio',
    'reprocessar',
  ],
  leitor: ['baixar_audio'],
}

test.group('permissões de mensagem (C14)', () => {
  for (const role of ROLES) {
    for (const action of MESSAGE_ACTIONS) {
      test(`${role}: ${action}`, ({ assert }) => {
        const user = new User().fill({ role })
        assert.equal(canPerformMessageAction(user, action), allowed[role].includes(action))
        user.disabledAt = DateTime.now()
        assert.isFalse(canPerformMessageAction(user, action))
      })
    }
  }
})
