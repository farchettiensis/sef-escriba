import { test } from '@japa/runner'
import { trustOneProxyHop } from '#config/app'

/*
 * No Railway, o app recebe as requisições do proxy de borda, que acrescenta o
 * IP real do cliente ao X-Forwarded-For. Confiar em um salto (o do proxy) dá o
 * IP do cliente sem deixar que um X-Forwarded-For forjado escolha o IP usado
 * no limite de requisições.
 */
test.group('trustProxy', () => {
  test('confia no proxy imediatamente à frente do app', ({ assert }) => {
    assert.isTrue(trustOneProxyHop('10.0.0.7', 0))
  })

  test('não confia nos endereços que vieram antes no X-Forwarded-For', ({ assert }) => {
    assert.isFalse(trustOneProxyHop('203.0.113.9', 1))
  })
})
