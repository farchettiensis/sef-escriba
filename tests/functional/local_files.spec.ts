import { randomUUID } from 'node:crypto'
import { readdir, rm } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { dirname } from 'node:path'
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import logger from '@adonisjs/core/services/logger'
import env from '#start/env'
import audioStorage from '#services/audio_storage'
import { signLocalUrl } from '#services/local_files'
import { originalKey } from '#domain/audio_formats'

/*
 * ADR 0010, C15, C17, C23. O fluxo inteiro pelas rotas locais, com o mesmo
 * `fetch` que o navegador usaria. As URLs são relativas, como no app.
 */

const BASE = `http://${env.get('HOST')}:${env.get('PORT')}`
const AUDIO = Buffer.from('ID3 não é áudio de verdade, mas o tamanho confere')

function stored(overrides: Partial<{ ext: 'mp3' | 'ogg'; name: string; size: number }> = {}) {
  const ext = overrides.ext ?? 'mp3'
  return {
    originalKey: originalKey(randomUUID(), ext),
    originalFilename: overrides.name ?? `WhatsApp Audio 2024-03-09 at 20.15.31.${ext}`,
    sizeBytes: overrides.size ?? AUDIO.length,
  }
}

function put(url: string, body: Buffer, type = 'audio/mpeg') {
  return fetch(`${BASE}${url}`, { method: 'PUT', body, headers: { 'content-type': type } })
}

function statusOf(response: Promise<Response>) {
  return response.then((one) => one.status)
}

async function upload(message: ReturnType<typeof stored>, body = AUDIO) {
  const response = await put(await audioStorage.uploadUrl(message), body)
  if (response.status !== 200) throw new Error(`upload failed: ${response.status}`)
}

test.group('rotas locais (ADR 0010)', (group) => {
  group.teardown(() => rm(app.tmpPath('storage'), { recursive: true, force: true }))

  test('envia, confere e lê de volta com o tipo da tabela', async ({ assert }) => {
    const message = stored()
    await upload(message)

    assert.containSubset(await audioStorage.inspect(message.originalKey), {
      exists: true,
      size: AUDIO.length,
    })

    const response = await fetch(`${BASE}${await audioStorage.readUrl(message)}`)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'audio/mpeg')
    assert.isNull(response.headers.get('content-disposition'))
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    assert.match(response.headers.get('content-security-policy') ?? '', /^sandbox/)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), AUDIO)
  })

  test('download leva Content-Disposition attachment com o nome limpo', async ({ assert }) => {
    const message = stored({ name: 'Mensagem de São João.mp3' })
    await upload(message)

    const response = await fetch(
      `${BASE}${await audioStorage.readUrl(message, { download: true })}`
    )
    assert.equal(response.status, 200)
    assert.equal(
      response.headers.get('content-disposition'),
      `attachment; filename="Mensagem de Sao Joao.mp3"; filename*=UTF-8''Mensagem%20de%20S%C3%A3o%20Jo%C3%A3o.mp3`
    )
  })

  test('inspect de chave que não existe', async ({ assert }) => {
    assert.deepEqual(await audioStorage.inspect(stored().originalKey), { exists: false })
  })

  test('a chave nunca contém o nome original', async ({ assert }) => {
    const message = stored({ name: '../../segredo.mp3' })
    const url = await audioStorage.uploadUrl(message)
    assert.notInclude(url, 'segredo')
    assert.match(url, /^\/arquivos\/local\/mensagens\/[0-9a-f-]{36}\/original\.mp3\?/)
  })

  test('URL vencida: 403', async ({ assert }) => {
    const message = stored()
    const url = signLocalUrl(message.originalKey, 'upload', {
      qs: { type: 'audio/mpeg', size: String(AUDIO.length) },
      expiresIn: 1,
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.equal(await statusOf(put(url, AUDIO)), 403)
    assert.deepEqual(await audioStorage.inspect(message.originalKey), { exists: false })
  })

  test('chave adulterada: 403', async ({ assert }) => {
    const message = stored()
    const other = stored().originalKey
    const signed = await audioStorage.uploadUrl(message)
    const url = signed.replace(message.originalKey, other)
    assert.equal(await statusOf(put(url, AUDIO)), 403)
    assert.deepEqual(await audioStorage.inspect(other), { exists: false })
  })

  test('tamanho ou tipo adulterado na query: 403', async ({ assert }) => {
    const url = await audioStorage.uploadUrl(stored())
    const bigger = url.replace(`size=${AUDIO.length}`, `size=${AUDIO.length + 1}`)
    assert.equal(await statusOf(put(bigger, Buffer.concat([AUDIO, Buffer.from('x')]))), 403)
    const html = url.replace('type=audio%2Fmpeg', 'type=text%2Fhtml')
    assert.equal(await statusOf(put(html, AUDIO, 'text/html')), 403)
  })

  test('tipo diferente do assinado: 403', async ({ assert }) => {
    const message = stored()
    const response = await put(await audioStorage.uploadUrl(message), AUDIO, 'text/html')
    assert.equal(response.status, 403)
  })

  test('arquivo maior que o assinado: 413, e nada fica gravado', async ({ assert }) => {
    const message = stored()
    const url = await audioStorage.uploadUrl(message)
    const response = await put(url, Buffer.concat([AUDIO, Buffer.from('a mais')]))
    assert.equal(response.status, 413)
    assert.deepEqual(await audioStorage.inspect(message.originalKey), { exists: false })
  })

  test('arquivo menor que o assinado: 403', async ({ assert }) => {
    const message = stored()
    const response = await put(await audioStorage.uploadUrl(message), AUDIO.subarray(1))
    assert.equal(response.status, 403)
  })

  test('envio cortado no meio não deixa arquivo nem parcial', async ({ assert }) => {
    const message = stored({ size: 1000 })
    const url = await audioStorage.uploadUrl(message)
    const directory = app.tmpPath('storage', dirname(message.originalKey))

    await new Promise<void>((resolve) => {
      const req = httpRequest(`${BASE}${url}`, {
        method: 'PUT',
        headers: { 'content-type': 'audio/mpeg', 'content-length': '1000' },
      })
      req.on('error', () => resolve())
      req.write(Buffer.alloc(400), () => setTimeout(() => req.destroy(), 50))
    })

    /* O servidor percebe o corte e limpa; espera até 2 s. */
    let left: string[] = ['?']
    for (let attempt = 0; attempt < 40 && left.length; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      left = await readdir(directory).catch(() => [])
    }
    assert.deepEqual(left, [])
    assert.deepEqual(await audioStorage.inspect(message.originalKey), { exists: false })
  })

  test('URL de leitura não serve para gravar, nem a de envio para ler', async ({ assert }) => {
    const message = stored()
    await upload(message)
    const readUrl = await audioStorage.readUrl(message)
    assert.equal(await statusOf(put(readUrl, AUDIO)), 403)

    const uploadUrl = await audioStorage.uploadUrl(message)
    assert.equal(await statusOf(fetch(`${BASE}${uploadUrl}`)), 403)
  })

  test('chave fora de mensagens/ ou com ..: 403', async ({ assert }) => {
    for (const path of [
      '/arquivos/local/outros/arquivo.mp3',
      `/arquivos/local/mensagens/${randomUUID()}/..%2F..%2Fsegredo.mp3`,
      '/arquivos/local/mensagens/../../.env',
    ]) {
      const response = await fetch(`${BASE}${path}?type=audio%2Fmpeg&signature=x`)
      assert.oneOf(response.status, [403, 404], path)
      assert.notEqual(response.status, 200, path)
    }
  })

  test('nenhum log com a URL assinada (C23)', async ({ assert }) => {
    const symbol = Object.getOwnPropertySymbols(logger.pino).find(
      (one) => one.description === 'pino.stream'
    )!
    const stream = (logger.pino as any)[symbol] as { write: (line: string) => unknown }
    const original = stream.write
    const previousLevel = logger.pino.level
    const lines: string[] = []
    stream.write = (line: string) => {
      lines.push(line)
      return true
    }
    logger.pino.level = 'trace'
    try {
      const message = stored()
      await upload(message)
      await fetch(`${BASE}${await audioStorage.readUrl(message, { download: true })}`)
      await put(await audioStorage.uploadUrl(stored()), Buffer.concat([AUDIO, AUDIO]))
      const tampered = await audioStorage.uploadUrl(stored())
      await put(tampered.replace('signature=', 'signature=x'), AUDIO)
      /* Prova de que a captura funciona. */
      logger.info('marcador de captura')
    } finally {
      stream.write = original
      logger.pino.level = previousLevel
    }
    assert.include(lines.join('\n'), 'marcador de captura')
    assert.notMatch(lines.join('\n'), /signature=|X-Amz-Signature/)
  })
})
