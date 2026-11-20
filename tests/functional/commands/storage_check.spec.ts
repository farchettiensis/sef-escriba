import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { test } from '@japa/runner'
import ace from '@adonisjs/core/services/ace'
import env from '#start/env'
import drive from '@adonisjs/drive/services/main'
import StorageCheck from '../../../commands/storage_check.js'

test.group('storage:check', (group) => {
  group.each.setup(() => {
    ace.ui.switchMode('raw')
    return () => {
      ace.ui.switchMode('normal')
      drive.restore('main')
    }
  })

  test('grava, lê e apaga um arquivo de teste e sai com código 0', async ({ assert }) => {
    const command = await ace.create(StorageCheck, [])
    await command.exec()

    command.assertSucceeded()
    command.assertLogMatches(/armazenamento ok \(disco local\)/)

    const files = await drive.use().listAll('healthcheck')
    assert.lengthOf([...files.objects], 0)
  })

  test('S3 informa bucket e região sem credenciais, mesmo em produção', async ({ assert }) => {
    const source = `
      import 'reflect-metadata'
      import { Ignitor } from '@adonisjs/core'
      const root = new URL('./', import.meta.url)
      const importer = (path) => import(path.startsWith('.') ? new URL(path, root).href : path)
      await new Ignitor(root, { importer }).tap((app) => {
        app.ready(async () => {
          const { default: drive } = await import('@adonisjs/drive/services/main')
          drive.fake('main')
        })
      }).ace().handle(['storage:check'])
    `
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--import', '@poppinss/ts-exec', '--input-type=module', '-e', source],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NODE_ENV: 'production',
          DEV_LOGIN: 'false',
          GROQ_API_KEY: '',
          GOOGLE_CLIENT_ID: 'teste',
          GOOGLE_CLIENT_SECRET: 'teste',
          S3_BUCKET: 'bucket-de-teste',
          S3_REGION: 'sa-east-1',
          S3_ACCESS_KEY_ID: 'chave-nao-logar',
          S3_SECRET_ACCESS_KEY: 'segredo-nao-logar',
        },
      }
    ).catch((error) => {
      throw new Error(error.stderr || error.stdout || error.message)
    })
    assert.include(stdout, 'armazenamento ok (s3, bucket bucket-de-teste, sa-east-1)')
    assert.notInclude(stdout, 'chave-nao-logar')
    assert.notInclude(stdout, 'segredo-nao-logar')
  }).timeout(30_000)

  test('produção com disco local falha antes de gravar', async ({ assert }) => {
    const previous = env.get('NODE_ENV')
    const disk = drive.fake('main')
    try {
      env.set('NODE_ENV', 'production')
      const command = await ace.create(StorageCheck, [])
      await command.exec()
      command.assertFailed()
      command.assertLogMatches(/S3 não está configurado/)
      const files = await disk.listAll('healthcheck')
      assert.lengthOf([...files.objects], 0)
    } finally {
      env.set('NODE_ENV', previous)
    }
  })

  test('falha sem anunciar sucesso quando não consegue apagar o arquivo', async ({ assert }) => {
    const fake = drive.fake('main')
    fake.delete = async () => {
      throw new Error('exclusão recusada')
    }
    const command = await ace.create(StorageCheck, [])
    await command.exec()
    command.assertFailed()
    command.assertLogMatches(/falha ao apagar o arquivo de teste/)
    assert.isFalse(
      command.logger.getLogs().some(({ message }) => message.includes('armazenamento ok'))
    )
    const files = await fake.listAll('healthcheck')
    assert.lengthOf([...files.objects], 1)
  })

  test('sai com código 1 quando a leitura não bate com o que foi gravado', async () => {
    const fake = drive.fake('main')
    fake.get = async () => 'outra coisa'

    const command = await ace.create(StorageCheck, [])
    await command.exec()

    command.assertFailed()
  })
})
