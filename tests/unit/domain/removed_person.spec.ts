import { test } from '@japa/runner'
import { REMOVED_NAME, isRemovedEmail, removedEmail } from '#domain/removed_person'
import { normalizeEmail } from '#domain/email'

test.group('pessoa removida', () => {
  test('o nome que fica é "pessoa removida"', ({ assert }) => {
    assert.equal(REMOVED_NAME, 'pessoa removida')
  })

  test('o marcador no lugar do e-mail é único por pessoa e não é um e-mail', ({ assert }) => {
    const one = removedEmail('6f1c2c1e-1111-4e4e-8888-000000000001')
    const other = removedEmail('6f1c2c1e-1111-4e4e-8888-000000000002')
    assert.notEqual(one, other)
    assert.notInclude(one, '@')
    /* Nenhum e-mail do Google, normalizado, chega a ser igual ao marcador. */
    assert.equal(normalizeEmail(one), one)
  })

  test('reconhece o marcador e só ele', ({ assert }) => {
    assert.isTrue(isRemovedEmail(removedEmail('6f1c2c1e-1111-4e4e-8888-000000000001')))
    assert.isFalse(isRemovedEmail('maria@gmail.com'))
    assert.isFalse(isRemovedEmail('removida@gmail.com'))
  })
})
