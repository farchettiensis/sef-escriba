import { test } from '@japa/runner'
import { buildDriveDisk } from '#config/drive'

test.group('config/drive', () => {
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
