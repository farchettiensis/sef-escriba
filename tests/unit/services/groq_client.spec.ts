import { test } from '@japa/runner'
import logger from '@adonisjs/core/services/logger'
import { LoggerFactory } from '@adonisjs/core/factories/logger'
import {
  GROQ_MODEL,
  GROQ_URL,
  GroqClient,
  GroqError,
  MAX_RESPONSE_BYTES,
  QUOTA_AFTER_S,
  parseTranscript,
} from '#services/groq_client'
import { fakeGroq, groqFixture, groqLimited, groqReplying } from '#tests/groq_fake'

/* B7, C21: o cliente da Groq contra respostas gravadas. */

const AUDIO = new Uint8Array([79, 103, 103, 83])

async function kindOf(promise: Promise<unknown>) {
  const error = await failure(promise)
  return error.kind
}

async function failure(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    if (error instanceof GroqError) return error
    throw error
  }
  throw new Error('expected a GroqError')
}

test.group('cliente da Groq (C21)', () => {
  test('manda só o áudio e os parâmetros fixos, ao endereço fixo', async ({ assert }) => {
    const { client, calls } = await groqReplying('sucesso')
    await client.transcribe(AUDIO)

    assert.lengthOf(calls, 1)
    const [{ url, init, form }] = calls
    assert.equal(url, GROQ_URL)
    assert.equal(new URL(url).host, 'api.groq.com')
    assert.equal(init.method, 'POST')
    assert.equal(init.redirect, 'error')
    assert.instanceOf(init.signal, AbortSignal)
    assert.equal((init.headers as Record<string, string>).authorization, 'Bearer gsk_teste')

    assert.sameMembers(
      [...form.keys()],
      ['file', 'model', 'response_format', 'language', 'timestamp_granularities[]', 'temperature']
    )
    assert.equal(form.get('model'), GROQ_MODEL)
    assert.equal(form.get('response_format'), 'verbose_json')
    assert.equal(form.get('language'), 'pt')
    assert.equal(form.get('timestamp_granularities[]'), 'segment')
    const file = form.get('file') as File
    assert.equal(file.name, 'audio.ogg')
    assert.deepEqual(new Uint8Array(await file.arrayBuffer()), AUDIO)
  })

  test('devolve a resposta conferida, sem os campos que não usa', async ({ assert }) => {
    const { client } = await groqReplying('sucesso')
    const transcript = await client.transcribe(AUDIO)

    assert.equal(transcript.duration, 12.5)
    assert.lengthOf(transcript.segments, 3)
    assert.deepEqual(transcript.segments[0], {
      start: 0,
      end: 4.2,
      text: ' Boa noite, meus irmãos.',
      avg_logprob: -0.10536051565782628,
      no_speech_prob: 0.01,
    })
    assert.notProperty(transcript, 'x_groq')
  })

  test('registra tempo e limites em sucesso e recusa, sem conteúdo ou outros cabeçalhos (C23)', async ({
    assert,
    cleanup,
  }) => {
    const lines: string[] = []
    const original = logger.pino
    logger.pino = new LoggerFactory()
      .merge({ enabled: true, level: 'info' })
      .pushLogsTo(lines)
      .create().pino
    cleanup(() => {
      logger.pino = original
    })
    const body = await groqFixture('sucesso')
    for (const status of [200, 429]) {
      const { client } = fakeGroq(
        () =>
          new Response(body, {
            status,
            headers: {
              'x-ratelimit-limit-audio-seconds': '7200',
              'x-ratelimit-remaining-audio-seconds': '7192',
              'x-ratelimit-reset-audio-seconds': '4s',
              'x-ratelimit-limit-requests': '2000',
              'x-ratelimit-remaining-requests': '1999',
              'x-ratelimit-reset-requests': '43.2s',
              'authorization': 'segredo',
              'x-ratelimit-outro': 'segredo',
            },
          })
      )
      if (status === 200) await client.transcribe(AUDIO)
      else await failure(client.transcribe(AUDIO))
      const entry = lines
        .map((line) => JSON.parse(line))
        .find((line) => line.msg === 'groq respondeu' && line.status === status)
      assert.exists(entry)
      assert.isAtLeast(entry.elapsedMs, 0)
      assert.deepEqual(entry.rateLimits, {
        'x-ratelimit-limit-audio-seconds': '7200',
        'x-ratelimit-remaining-audio-seconds': '7192',
        'x-ratelimit-reset-audio-seconds': '4s',
        'x-ratelimit-limit-requests': '2000',
        'x-ratelimit-remaining-requests': '1999',
        'x-ratelimit-reset-requests': '43.2s',
      })
    }
    assert.notInclude(lines.join(''), 'segredo')
    assert.notInclude(lines.join(''), 'Boa noite')
    assert.notInclude(lines.join(''), 'gsk_teste')
  })

  test('omite limites ausentes, inválidos ou longos no log (C23)', async ({ assert, cleanup }) => {
    const lines: string[] = []
    const original = logger.pino
    logger.pino = new LoggerFactory()
      .merge({ enabled: true, level: 'info' })
      .pushLogsTo(lines)
      .create().pino
    cleanup(() => {
      logger.pino = original
    })
    const body = await groqFixture('sucesso')
    const { client } = fakeGroq(
      () =>
        new Response(body, {
          headers: {
            'x-ratelimit-limit-requests': 'segredo',
            'x-ratelimit-reset-requests': 'x'.repeat(200),
          },
        })
    )
    await client.transcribe(AUDIO)
    const entry = lines
      .map((line) => JSON.parse(line))
      .find((line) => line.msg === 'groq respondeu')
    assert.exists(entry)
    assert.deepEqual(entry.rateLimits, {})
  })

  test('429 e 5xx são passageiros; a fila tenta de novo', async ({ assert }) => {
    const limited = groqLimited('erro_429_hora')
    const error = await failure(limited.client.transcribe(AUDIO))
    assert.equal(error.kind, 'retry')
    assert.equal(error.status, 429)
    assert.equal(error.waitS, 425)

    const down = fakeGroq(() => new Response('<html>bad gateway</html>', { status: 502 }))
    assert.equal(await kindOf(down.client.transcribe(AUDIO)), 'retry')
  })

  test('429 com espera de mais de 1 hora é a cota do dia (#41)', async ({ assert }) => {
    const daily = groqLimited('erro_429_dia')
    const error = await failure(daily.client.transcribe(AUDIO))
    assert.equal(error.kind, 'quota')
    assert.equal(error.status, 429)
    assert.equal(error.waitS, 34650)
    /* O corpo cita o limite; o erro não (C23). */
    assert.notInclude(error.message, 'ASPD')
    assert.notInclude(error.message, 'org_fixture')
  })

  test('1 hora em ponto ainda é a cota da hora', async ({ assert }) => {
    const limited = groqLimited('erro_429_dia', { 'retry-after': String(QUOTA_AFTER_S) })
    const error = await failure(limited.client.transcribe(AUDIO))
    assert.equal(error.kind, 'retry')
    assert.equal(error.waitS, QUOTA_AFTER_S)
  })

  test('retry-after em data HTTP vira segundos', async ({ assert }) => {
    const later = new Date(Date.now() + 10 * 3600_000).toUTCString()
    const limited = groqLimited('erro_429_hora', { 'retry-after': later })
    const error = await failure(limited.client.transcribe(AUDIO))
    assert.equal(error.kind, 'quota')
    assert.closeTo(error.waitS!, 10 * 3600, 2)
  })

  test('sem retry-after válido, é a cota da hora; o corpo nunca decide', async ({ assert }) => {
    /* O corpo da fixture do dia diz "9h37m30s"; sem o cabeçalho, não vale. */
    for (const value of ['', 'logo', '-30', '1e9x', 'NaN']) {
      const limited = groqLimited('erro_429_dia', { 'retry-after': value })
      const error = await failure(limited.client.transcribe(AUDIO))
      assert.equal(error.kind, 'retry', `retry-after: ${value}`)
      assert.isUndefined(error.waitS, `retry-after: ${value}`)
    }
  })

  test('retry-after absurdo é nenhuma espera', async ({ assert }) => {
    const limited = groqLimited('erro_429_dia', { 'retry-after': '9'.repeat(400) })
    const error = await failure(limited.client.transcribe(AUDIO))
    assert.equal(error.kind, 'retry')
    assert.isUndefined(error.waitS)
  })

  test('espera curta com folga na cota da hora é a cota do dia', async ({ assert }) => {
    /* A cota da hora tem 5300 s sobrando; o áudio pede 600: não foi ela que recusou. */
    const short = { 'retry-after': '1800' }
    const daily = groqLimited('erro_429_dia', short)
    const error = await failure(daily.client.transcribe(AUDIO, { durationS: 600 }))
    assert.equal(error.kind, 'quota')
    assert.equal(error.waitS, 1800)

    /* Sem folga na hora, é a hora. */
    const hourly = groqLimited('erro_429_hora')
    assert.equal(await kindOf(hourly.client.transcribe(AUDIO, { durationS: 600 })), 'retry')

    /* Sem a duração, ou sem o cabeçalho da hora, não dá para saber: a hora. */
    const unknown = groqLimited('erro_429_dia', short)
    assert.equal(await kindOf(unknown.client.transcribe(AUDIO)), 'retry')
    const bare = groqLimited('erro_429_dia', {
      ...short,
      'x-ratelimit-remaining-audio-seconds': '',
    })
    assert.equal(await kindOf(bare.client.transcribe(AUDIO, { durationS: 600 })), 'retry')
  })

  test('retry-after fora de um 429 não muda nada', async ({ assert }) => {
    const down = fakeGroq(
      () => new Response('{}', { status: 503, headers: { 'retry-after': '86400' } })
    )
    assert.equal(await kindOf(down.client.transcribe(AUDIO)), 'retry')
  })

  test('400 é recusa; 401 é acesso; nenhum traz o corpo da resposta', async ({ assert }) => {
    const refused = await groqReplying('erro_400', 400)
    const error = await failure(refused.client.transcribe(AUDIO))
    assert.equal(error.kind, 'refused')
    assert.notInclude(error.message, 'segredo')
    assert.notInclude(error.message, 'valid media')

    const denied = fakeGroq(() => new Response('{}', { status: 401 }))
    assert.equal(await kindOf(denied.client.transcribe(AUDIO)), 'unauthorized')
  })

  test('resposta malformada, não JSON ou grande demais é falha da etapa', async ({ assert }) => {
    const malformed = await groqReplying('malformada')
    assert.equal(await kindOf(malformed.client.transcribe(AUDIO)), 'malformed')

    const html = fakeGroq(() => new Response('<html></html>', { status: 200 }))
    assert.equal(await kindOf(html.client.transcribe(AUDIO)), 'malformed')

    const huge = fakeGroq(() => new Response(new Uint8Array(MAX_RESPONSE_BYTES + 1)))
    assert.equal(await kindOf(huge.client.transcribe(AUDIO)), 'malformed')

    /* Sem Content-Length, o limite vale na leitura. */
    const chunk = new Uint8Array(1024 * 1024)
    let sent = 0
    const stream = new ReadableStream({
      pull(controller) {
        if (sent > MAX_RESPONSE_BYTES) return controller.close()
        sent += chunk.byteLength
        controller.enqueue(chunk)
      },
    })
    const endless = fakeGroq(() => new Response(stream))
    assert.equal(await kindOf(endless.client.transcribe(AUDIO)), 'malformed')
    assert.isAtMost(sent, MAX_RESPONSE_BYTES + 2 * chunk.byteLength)
  })

  test('rede fora, ou tempo esgotado, é passageiro', async ({ assert }) => {
    const offline = fakeGroq(() => {
      throw new TypeError('fetch failed')
    })
    assert.equal(await kindOf(offline.client.transcribe(AUDIO)), 'retry')

    const slow = new GroqClient({
      apiKey: () => 'gsk_teste',
      timeoutMs: 20,
      fetch: (_url, init) =>
        new Promise((_resolve, reject) =>
          init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))
        ),
    })
    assert.equal(await kindOf(slow.transcribe(AUDIO)), 'retry')
  })

  test('sem chave, nem chama', async ({ assert }) => {
    const { client, calls } = fakeGroq(() => new Response('{}'), { apiKey: undefined })
    assert.equal(await kindOf(client.transcribe(AUDIO)), 'unconfigured')
    assert.lengthOf(calls, 0)
  })
})

test.group('esquema da resposta (C21)', () => {
  const valid = async () => JSON.parse(await groqFixture('sucesso'))

  test('aceita a resposta gravada', async ({ assert }) => {
    const transcript = await parseTranscript(await valid())
    assert.lengthOf(transcript.segments, 3)
  })

  test('recusa fim antes do início, fora de ordem e depois da duração', async ({ assert }) => {
    const cases: Array<(body: any) => void> = [
      (body) => (body.segments[0].end = -1),
      (body) => (body.segments[2].end = 4),
      (body) => (body.segments[2].start = 1),
      (body) => (body.segments[2].end = 15),
      (body) => (body.segments[0].avg_logprob = 0.5),
      (body) => (body.segments[0].start = '0'),
      (body) => delete body.segments,
      (body) => (body.text = 42),
    ]
    for (const change of cases) {
      const body = await valid()
      change(body)
      await assert.rejects(() => parseTranscript(body), GroqError)
    }
    await assert.rejects(() => parseTranscript(null), GroqError)
  })

  test('aceita um fim até 2 s depois da duração', async ({ assert }) => {
    const body = await valid()
    body.segments[2].end = 14
    const transcript = await parseTranscript(body)
    assert.lengthOf(transcript.segments, 3)
  })
})
