import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import type { GetObjectCommand } from '@aws-sdk/client-s3'
import { test } from '@japa/runner'
import { Disk } from '@adonisjs/drive'
import { S3Driver } from '@adonisjs/drive/drivers/s3'
import { AudioStorage, OriginalUnavailable, s3ConditionalRead } from '#services/audio_storage'
import { convertedKey, originalKey } from '#domain/audio_formats'
import { buildDriveDisk } from '#config/drive'

/*
 * O que a ADR 0010 deixa sem teste é o S3 em si. A assinatura, porém, sai
 * sem rede: aqui se confere que a URL do S3 assina o que C15 e C17 pedem.
 * Credenciais falsas; nada sai da máquina.
 */
function s3Storage() {
  const disk = buildDriveDisk({
    S3_BUCKET: 'sef-escriba-teste',
    S3_REGION: 'sa-east-1',
    S3_ACCESS_KEY_ID: 'AKIAFAKE',
    S3_SECRET_ACCESS_KEY: 'fake',
  })
  if (disk.kind !== 's3') throw new Error('expected the S3 disk')
  return new AudioStorage(() => new Disk(new S3Driver(disk.options)))
}

const message = () => ({
  originalKey: originalKey(randomUUID(), 'm4a'),
  originalFilename: 'Mensagem de São João.m4a',
  sizeBytes: 1234,
})

test.group('AudioStorage com S3', () => {
  test('PUT de 15 minutos, com Content-Type e Content-Length assinados', async ({ assert }) => {
    const one = message()
    const url = new URL(await s3Storage().uploadUrl(one))

    /* A origem que a CSP libera (config/shield.ts, mediaOrigins). */
    assert.equal(url.origin, 'https://sef-escriba-teste.s3.sa-east-1.amazonaws.com')
    assert.equal(url.pathname, `/${one.originalKey}`)
    assert.equal(url.searchParams.get('X-Amz-Expires'), '900')
    const signed = url.searchParams.get('X-Amz-SignedHeaders')!.split(';')
    assert.includeMembers(signed, ['content-length', 'content-type', 'host'])
  })

  test('PUT sem checksum do corpo vazio na URL', async ({ assert }) => {
    const url = new URL(await s3Storage().uploadUrl(message()))
    for (const name of url.searchParams.keys()) {
      assert.notMatch(name.toLowerCase(), /checksum/, name)
    }
  })

  test('GET de 1 hora, com o tipo da tabela e, no download, attachment', async ({ assert }) => {
    const one = message()
    const play = new URL(await s3Storage().readUrl(one))
    assert.equal(play.origin, 'https://sef-escriba-teste.s3.sa-east-1.amazonaws.com')
    assert.equal(play.searchParams.get('X-Amz-Expires'), '3600')
    assert.equal(play.searchParams.get('response-content-type'), 'audio/mp4')
    assert.isNull(play.searchParams.get('response-content-disposition'))

    const download = new URL(await s3Storage().readUrl(one, { download: true }))
    assert.equal(
      download.searchParams.get('response-content-disposition'),
      `attachment; filename="Mensagem de Sao Joao.m4a"; filename*=UTF-8''Mensagem%20de%20S%C3%A3o%20Jo%C3%A3o.m4a`
    )
  })

  test('player: GET de 1 hora do convertido, nunca do original (C17)', async ({ assert }) => {
    const id = randomUUID()
    const url = new URL(await s3Storage().playUrl({ convertedKey: convertedKey(id) }))
    assert.equal(url.origin, 'https://sef-escriba-teste.s3.sa-east-1.amazonaws.com')
    assert.equal(url.pathname, `/mensagens/${id}/convertido.ogg`)
    assert.equal(url.searchParams.get('X-Amz-Expires'), '3600')
    assert.equal(url.searchParams.get('response-content-type'), 'audio/ogg')
    assert.isNull(url.searchParams.get('response-content-disposition'))
  })

  test('player sem convertido ou com chave fora de mensagens/: recusa', async ({ assert }) => {
    await assert.rejects(() => s3Storage().playUrl({ convertedKey: null }))
    await assert.rejects(() => s3Storage().playUrl({ convertedKey: 'outra/coisa.ogg' }))
  })

  test('recusa chave fora de mensagens/ e tamanho fora dos limites', async ({ assert }) => {
    const storage = s3Storage()
    await assert.rejects(() =>
      storage.uploadUrl({ ...message(), originalKey: 'outros/arquivo.mp3' })
    )
    await assert.rejects(() => storage.inspect('outros/arquivo.mp3'))
    await assert.rejects(() => storage.uploadUrl({ ...message(), sizeBytes: 0 }))
    await assert.rejects(() =>
      storage.uploadUrl({ ...message(), sizeBytes: 100 * 1024 * 1024 + 1 })
    )
  })
})

test.group('leitura condicional do original no S3 (C15)', () => {
  const key = originalKey(randomUUID(), 'm4a')

  function failing(status: number) {
    return {
      send: async () => {
        throw Object.assign(new Error('falha'), { $metadata: { httpStatusCode: status } })
      },
    }
  }

  test('GetObject com IfMatch no ETag da confirmação', async ({ assert }) => {
    const sent: unknown[] = []
    const body = Readable.from([Buffer.from('áudio')])
    const client = {
      send: async (command: unknown) => {
        sent.push((command as GetObjectCommand).input)
        return { Body: body }
      },
    }
    const read = s3ConditionalRead(() => client as never, 'sef-escriba-teste')
    assert.strictEqual(await read(key, '"abc"'), body)
    assert.deepEqual(sent, [{ Bucket: 'sef-escriba-teste', Key: key, IfMatch: '"abc"' }])
  })

  test('412 é objeto trocado; 404 é objeto sumido; o resto sobe para a fila tentar de novo', async ({
    assert,
  }) => {
    const reason = async (status: number) => {
      try {
        await s3ConditionalRead(() => failing(status) as never, 'b')(key, '"abc"')
      } catch (error) {
        return error instanceof OriginalUnavailable ? error.reason : 'outro'
      }
      return 'nenhum'
    }
    assert.equal(await reason(412), 'changed')
    assert.equal(await reason(404), 'missing')
    assert.equal(await reason(503), 'outro')
  })
})
