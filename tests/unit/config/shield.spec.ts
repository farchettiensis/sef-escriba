import { test } from '@japa/runner'
import { mediaOrigins } from '#config/shield'

test.group('config/shield', () => {
  test('com S3, a CSP libera a origem do bucket', ({ assert }) => {
    assert.deepEqual(mediaOrigins('sef-escriba-media', 'sa-east-1'), [
      'https://sef-escriba-media.s3.sa-east-1.amazonaws.com',
    ])
  })

  test('sem S3, só o próprio app', ({ assert }) => {
    assert.deepEqual(mediaOrigins(undefined, undefined), [])
    assert.deepEqual(mediaOrigins('sef-escriba-media', undefined), [])
  })
})
