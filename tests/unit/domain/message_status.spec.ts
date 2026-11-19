import { test } from '@japa/runner'
import { canTransition, MESSAGE_STATUSES } from '#domain/message_status'

const valid = new Set([
  'enviando:enviada',
  'enviando:falhou',
  'enviada:processando',
  'enviada:falhou',
  'processando:pronta',
  'processando:falhou',
  'pronta:em_revisao',
  'em_revisao:aprovada',
  'aprovada:em_revisao',
  'falhou:enviada',
])

test.group('message_status', () => {
  for (const from of MESSAGE_STATUSES) {
    for (const to of MESSAGE_STATUSES) {
      test(`${from} → ${to}`, ({ assert }) => {
        assert.equal(canTransition(from, to), valid.has(`${from}:${to}`))
      })
    }
  }
})
