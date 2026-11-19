import { test } from '@japa/runner'
import { localFilesEnabled, registerLocalFileRoutes } from '#services/local_files'

/*
 * ADR 0010 e C15: as rotas locais só existem com o disco `fs` e fora da
 * produção. Um erro aqui abriria o servidor de produção ao envio de arquivos.
 */
function recorder() {
  const registered: string[] = []
  const registrar = {
    get: (pattern: string) => registered.push(`GET ${pattern}`),
    put: (pattern: string) => registered.push(`PUT ${pattern}`),
  }
  return { registered, registrar: registrar as any }
}

test.group('rotas locais: quando existem', () => {
  test('com NODE_ENV=production, as rotas não existem', ({ assert }) => {
    const { registered, registrar } = recorder()
    assert.isFalse(registerLocalFileRoutes(registrar, { disk: 'fs', nodeEnv: 'production' }))
    assert.deepEqual(registered, [])
  })

  test('com S3, as rotas não existem, em nenhum ambiente', ({ assert }) => {
    for (const nodeEnv of ['development', 'test', 'production']) {
      const { registered, registrar } = recorder()
      assert.isFalse(registerLocalFileRoutes(registrar, { disk: 's3', nodeEnv }))
      assert.deepEqual(registered, [])
    }
  })

  test('com o disco fs, em desenvolvimento e testes, as duas existem', ({ assert }) => {
    for (const nodeEnv of ['development', 'test']) {
      const { registered, registrar } = recorder()
      assert.isTrue(registerLocalFileRoutes(registrar, { disk: 'fs', nodeEnv }))
      assert.deepEqual(registered, ['PUT /arquivos/local/*', 'GET /arquivos/local/*'])
    }
  })

  test('NODE_ENV ausente conta como fora da produção só se o disco for fs', ({ assert }) => {
    assert.isTrue(localFilesEnabled({ disk: 'fs', nodeEnv: undefined }))
    assert.isFalse(localFilesEnabled({ disk: 's3', nodeEnv: undefined }))
  })
})
