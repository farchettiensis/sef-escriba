import { test } from '@japa/runner'
import { normalizeEmail } from '#domain/email'

test.group('normalizeEmail', () => {
  test('remove espaços e passa para minúsculas', ({ assert }) => {
    assert.equal(normalizeEmail('  Maria.Silva@Gmail.COM '), 'maria.silva@gmail.com')
  })

  test('não remove pontos nem sufixos do Gmail', ({ assert }) => {
    assert.equal(normalizeEmail('m.a.r.i.a+sef@gmail.com'), 'm.a.r.i.a+sef@gmail.com')
  })
})
