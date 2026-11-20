import { test } from '@japa/runner'
import { assertProcessEnv, processEnvProblems, processRole } from '#start/process_env'

/* C29: cada processo exige só o que usa, e em produção recusa o segredo do outro. */

const secret = (value: string) => ({ release: () => value })

const google = {
  APP_KEY: secret('chave'),
  GOOGLE_CLIENT_ID: 'id',
  GOOGLE_CLIENT_SECRET: secret('segredo'),
}
const worker = { S3_BUCKET: 'sef-escriba', GROQ_API_KEY: secret('gsk') }

test.group('processRole', () => {
  test('queue:work é o worker; o resto é o web', ({ assert }) => {
    assert.equal(processRole(['node', 'ace.js', 'queue:work']), 'worker')
    assert.equal(processRole(['node', 'build/ace.js', 'queue:work', '--queue=default']), 'worker')
    assert.equal(processRole(['node', 'bin/server.js']), 'web')
    assert.equal(processRole(['node', 'ace.js', 'migration:run', '--force']), 'web')
    assert.equal(processRole(['node', 'ace.js', 'test']), 'web')
    /* Só depois do script: um caminho chamado queue:work não conta. */
    assert.equal(processRole(['queue:work', 'bin/server.js']), 'web')
  })
})

test.group('web', () => {
  test('exige a APP_KEY e o login com Google, em qualquer ambiente', ({ assert }) => {
    assert.deepEqual(processEnvProblems('web', { NODE_ENV: 'production', ...google }), [])
    assert.deepEqual(processEnvProblems('web', { NODE_ENV: 'development' }), [
      'APP_KEY é obrigatória no web',
      'GOOGLE_CLIENT_ID é obrigatória no web',
      'GOOGLE_CLIENT_SECRET é obrigatória no web',
    ])
    assert.deepEqual(
      processEnvProblems('web', { NODE_ENV: 'test', ...google, GOOGLE_CLIENT_SECRET: secret('') }),
      ['GOOGLE_CLIENT_SECRET é obrigatória no web']
    )
  })

  test('em produção, recusa a chave da Groq', ({ assert }) => {
    assert.deepEqual(processEnvProblems('web', { NODE_ENV: 'production', ...google, ...worker }), [
      'GROQ_API_KEY não pode estar no web (C29)',
    ])
    /* Em desenvolvimento, um .env só serve os dois processos. */
    assert.deepEqual(
      processEnvProblems('web', { NODE_ENV: 'development', ...google, ...worker }),
      []
    )
  })
})

test.group('worker', () => {
  test('em produção, exige S3 e Groq e recusa a APP_KEY e o segredo do Google', ({ assert }) => {
    assert.deepEqual(processEnvProblems('worker', { NODE_ENV: 'production', ...worker }), [])
    assert.deepEqual(processEnvProblems('worker', { NODE_ENV: 'production', ...google }), [
      'S3_BUCKET é obrigatória no worker',
      'GROQ_API_KEY é obrigatória no worker',
      'APP_KEY não pode estar no worker (C29)',
      'GOOGLE_CLIENT_SECRET não pode estar no worker (C29)',
    ])
  })

  test('fora da produção, sobe sem Google, sem S3 e sem Groq', ({ assert }) => {
    assert.deepEqual(processEnvProblems('worker', { NODE_ENV: 'development' }), [])
    assert.deepEqual(processEnvProblems('worker', { NODE_ENV: 'development', ...google }), [])
  })

  test('o boot falha com todos os problemas pelo nome', ({ assert }) => {
    assert.throws(
      () => assertProcessEnv('worker', { NODE_ENV: 'production' }),
      /processo worker:\n- S3_BUCKET é obrigatória no worker\n- GROQ_API_KEY é obrigatória no worker/
    )
    assert.doesNotThrow(() => assertProcessEnv('worker', { NODE_ENV: 'production', ...worker }))
  })
})

test.group('entrada de desenvolvimento (ADR 0011)', () => {
  test('DEV_LOGIN=true em produção é erro de boot; fora dela, ou desligada, passa', ({
    assert,
  }) => {
    assert.deepEqual(
      processEnvProblems('web', { NODE_ENV: 'production', ...google, DEV_LOGIN: true }),
      ['DEV_LOGIN não pode estar ligada em produção (ADR 0011)']
    )
    assert.deepEqual(
      processEnvProblems('web', { NODE_ENV: 'production', ...google, DEV_LOGIN: false }),
      []
    )
    assert.deepEqual(
      processEnvProblems('web', { NODE_ENV: 'development', ...google, DEV_LOGIN: true }),
      []
    )
    assert.deepEqual(
      processEnvProblems('worker', { NODE_ENV: 'production', ...worker, DEV_LOGIN: true }),
      ['DEV_LOGIN não pode estar ligada em produção (ADR 0011)']
    )
  })
})
