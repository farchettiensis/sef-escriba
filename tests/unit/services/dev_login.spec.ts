import { test } from '@japa/runner'
import { devLoginEnabled, registerDevLoginRoutes } from '#services/dev_login'

/*
 * ADR 0011: a entrada de desenvolvimento só existe com DEV_LOGIN=true e fora
 * da produção. Um erro aqui deixaria qualquer pessoa entrar como qualquer outra.
 */
function recorder() {
  const registered: string[] = []
  const route = (method: string) => (pattern: string) => {
    registered.push(`${method} ${pattern}`)
    return { where: () => undefined }
  }
  return { registered, registrar: { get: route('GET'), post: route('POST') } as any }
}

test.group('entrada de desenvolvimento: quando existe', () => {
  test('em produção, nunca, nem com DEV_LOGIN=true', ({ assert }) => {
    const { registered, registrar } = recorder()
    assert.isFalse(devLoginEnabled({ nodeEnv: 'production', flag: true }))
    assert.isFalse(registerDevLoginRoutes(registrar, { nodeEnv: 'production', flag: true }))
    assert.deepEqual(registered, [])
  })

  test('sem DEV_LOGIN=true, em nenhum ambiente', ({ assert }) => {
    for (const nodeEnv of ['development', 'test', undefined]) {
      for (const flag of [false, undefined]) {
        const { registered, registrar } = recorder()
        assert.isFalse(registerDevLoginRoutes(registrar, { nodeEnv, flag }))
        assert.deepEqual(registered, [])
      }
    }
  })

  test('com DEV_LOGIN=true, em desenvolvimento e testes, as três existem', ({ assert }) => {
    for (const nodeEnv of ['development', 'test']) {
      const { registered, registrar } = recorder()
      assert.isTrue(registerDevLoginRoutes(registrar, { nodeEnv, flag: true }))
      assert.deepEqual(registered, ['GET /dev/entrar', 'POST /dev/entrar', 'POST /dev/entrar/:id'])
    }
  })

  test('NODE_ENV ausente não conta como produção, mas DEV_LOGIN ainda é preciso', ({ assert }) => {
    assert.isTrue(devLoginEnabled({ nodeEnv: undefined, flag: true }))
    assert.isFalse(devLoginEnabled({ nodeEnv: undefined, flag: undefined }))
  })
})
