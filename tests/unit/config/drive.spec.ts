import { test } from '@japa/runner'
import { buildDriveDisk } from '#config/drive'

test.group('config/drive', () => {
  for (const name of ['S3_REGION', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY']) {
    for (const bucket of [undefined, '']) {
      test(`${name} sem bucket (${String(bucket)}) recusa boot sem vazar valores`, ({ assert }) => {
        let failure: Error | undefined
        try {
          buildDriveDisk({ S3_BUCKET: bucket, [name]: 'valor-privado' })
        } catch (error) {
          failure = error as Error
        }
        assert.exists(failure)
        assert.include(failure!.message, 'S3_BUCKET')
        assert.notInclude(failure!.message, 'valor-privado')
      })
    }
  }

  test('S3 vazio continua com disco local', ({ assert }) => {
    assert.equal(
      buildDriveDisk({
        S3_BUCKET: '',
        S3_REGION: '',
        S3_ACCESS_KEY_ID: '',
        S3_SECRET_ACCESS_KEY: '',
      }).kind,
      'fs'
    )
  })

  test('S3_BUCKET sem S3_REGION falha no boot com mensagem clara', async ({ assert }) => {
    assert.throws(() => buildDriveDisk({ S3_BUCKET: 'b' }), /S3_BUCKET is set but S3_REGION is not/)
  })

  test('S3_BUCKET completo usa o S3', async ({ assert }) => {
    const disk = buildDriveDisk({
      S3_BUCKET: 'b',
      S3_REGION: 'sa-east-1',
      S3_ACCESS_KEY_ID: 'k',
      S3_SECRET_ACCESS_KEY: 's',
    })
    assert.equal(disk.kind, 's3')
  })

  test('S3_BUCKET sem chave de acesso falha', async ({ assert }) => {
    assert.throws(
      () => buildDriveDisk({ S3_BUCKET: 'b', S3_REGION: 'sa-east-1' }),
      /S3_BUCKET is set but S3_ACCESS_KEY_ID is not/
    )
  })

  test('sem S3_BUCKET usa o disco local privado', async ({ assert }) => {
    assert.equal(buildDriveDisk({}).kind, 'fs')
  })
})
