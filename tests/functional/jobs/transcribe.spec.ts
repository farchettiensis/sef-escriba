import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import drive from '@adonisjs/drive/services/main'
import Meeting from '#models/meeting'
import Message from '#models/message'
import Segment from '#models/segment'
import type { MessageStatus } from '#domain/message_status'
import { convertedKey } from '#domain/audio_formats'
import { GROQ_REASONS } from '#services/groq_client'
import { ENGINE, NO_SPEECH, QUOTA_WAIT_LIMIT, transcribe } from '#services/transcription'
import Transcribe, { GAVE_UP } from '#jobs/transcribe'
import { makeUser } from '#tests/helpers'
import {
  fakeGroq,
  groqFixture,
  groqLimitResponse,
  groqLimited,
  groqReplying,
} from '#tests/groq_fake'

/*
 * B7, C18, C21. A etapa da transcrição contra respostas gravadas da Groq.
 * Nenhum teste chama a Groq de verdade.
 */

const CONVERTED = Buffer.from('OggS convertido de mentira')

async function processing(overrides: Partial<Message> = {}) {
  const id = randomUUID()
  const author = await makeUser({ role: 'revisor', email: `${id}@example.com` })
  const meeting = await Meeting.firstOrCreate(
    { heldOn: DateTime.fromISO('2026-11-11') },
    { notes: null }
  )
  const message = await Message.create({
    id,
    meetingId: meeting.id,
    title: 'Mensagem',
    status: 'processando',
    originalKey: `mensagens/${id}/original.ogg`,
    originalFilename: 'audio.ogg',
    contentType: 'audio/ogg',
    sizeBytes: 1024,
    uploadedBy: author.id,
    convertedKey: convertedKey(id),
    durationMs: 12_500,
    ...overrides,
  })
  await drive.use().put(convertedKey(id), CONVERTED)
  return message
}

const setStatus = (id: string, status: MessageStatus) =>
  db.from('messages').where('id', id).update({ status })

test.group('transcrição (C18, C21)', (group) => {
  group.teardown(() => rm(app.tmpPath('storage'), { recursive: true, force: true }))

  test('grava a resposta bruta, os segmentos e passa para pronta', async ({ assert }) => {
    const message = await processing()
    const { client, calls } = await groqReplying('sucesso')

    assert.equal(await transcribe(message.id, { groq: client }), 'transcribed')

    /* Só o convertido vai para a Groq. */
    const sent = calls[0].form.get('file') as File
    assert.deepEqual(Buffer.from(await sent.arrayBuffer()), CONVERTED)

    await message.refresh()
    assert.equal(message.status, 'pronta')
    assert.isNull(message.failureReason)

    const raw = await db.from('engine_transcripts').where('message_id', message.id)
    assert.lengthOf(raw, 1)
    assert.equal(raw[0].engine, ENGINE)
    assert.equal(raw[0].payload.segments.length, 3)
    assert.notProperty(raw[0].payload.segments[0], 'tokens')

    /* O segmento só de espaços some; as posições seguem em ordem. */
    const segments = await Segment.query().where('message_id', message.id).orderBy('position')
    assert.deepEqual(
      segments.map((segment) => [segment.position, segment.startMs, segment.endMs, segment.text]),
      [
        [0, 0, 4200, 'Boa noite, meus irmãos.'],
        [1, 5000, 12500, 'Que a paz do Senhor esteja convosco.'],
      ]
    )
    assert.closeTo(segments[0].confidence!, 0.9, 1e-9)
    assert.closeTo(segments[1].confidence!, 0.5, 1e-9)
  })

  test('429 da hora vira espera, sem as tentativas da fila; nada é gravado', async ({ assert }) => {
    /* 750 s, como no corpo da fixture: mais do que os 100 s que sobram na hora. */
    const message = await processing({ durationMs: 750_000 })
    const { client } = groqLimited('erro_429_hora')
    const before = DateTime.now()

    assert.equal(await transcribe(message.id, { groq: client }), 'waiting')
    await message.refresh()
    assert.equal(message.status, 'processando')
    assert.lengthOf(await db.from('engine_transcripts'), 0)
    assert.lengthOf(await db.from('segments'), 0)
    assert.closeTo(
      message.quotaWaitUntil!.toMillis(),
      before.plus({ seconds: 425 }).toMillis(),
      5_000
    )
    assert.closeTo(message.quotaWaitSince!.toMillis(), before.toMillis(), 5_000)
  })

  test('429 sem retry-after sobe para a fila tentar de novo', async ({ assert }) => {
    const message = await processing({ durationMs: 750_000 })
    const { client } = groqLimited('erro_429_hora', { 'retry-after': '' })

    await assert.rejects(() => transcribe(message.id, { groq: client }))
    await message.refresh()
    assert.isNull(message.quotaWaitUntil)
  })

  test('cota do dia: continua em processando, aguardando até o horário pedido (#41)', async ({
    assert,
  }) => {
    const message = await processing()
    const { client } = groqLimited('erro_429_dia')
    const before = DateTime.now()

    assert.equal(await transcribe(message.id, { groq: client }), 'waiting')
    await message.refresh()
    assert.equal(message.status, 'processando')
    assert.isNull(message.failureReason)
    const expected = before.plus({ seconds: 34650 }).toMillis()
    assert.closeTo(message.quotaWaitUntil!.toMillis(), expected, 5_000)
    assert.closeTo(message.quotaWaitSince!.toMillis(), before.toMillis(), 5_000)
    assert.lengthOf(await db.from('engine_transcripts'), 0)
  })

  test('esperar de novo mantém o início da espera', async ({ assert }) => {
    const since = DateTime.now().minus({ days: 1 })
    const message = await processing({ quotaWaitSince: since })
    const { client } = groqLimited('erro_429_dia')

    assert.equal(await transcribe(message.id, { groq: client }), 'waiting')
    await message.refresh()
    assert.equal(message.quotaWaitSince!.toMillis(), since.toMillis())
    assert.isAbove(message.quotaWaitUntil!.toMillis(), DateTime.now().toMillis())
  })

  test('a espera pedida não passa de 3 dias', async ({ assert }) => {
    const message = await processing()
    const { client } = groqLimited('erro_429_dia', { 'retry-after': String(30 * 86400) })

    assert.equal(await transcribe(message.id, { groq: client }), 'waiting')
    await message.refresh()
    const limit = DateTime.now().plus(QUOTA_WAIT_LIMIT).toMillis()
    assert.closeTo(message.quotaWaitUntil!.toMillis(), limit, 5_000)
  })

  test('a espera não passa de 3 dias contados do início da primeira', async ({ assert }) => {
    const since = DateTime.now().minus({ hours: 60 })
    const message = await processing({ quotaWaitSince: since })
    const { client } = groqLimited('erro_429_dia', { 'retry-after': String(20 * 3600) })

    assert.equal(await transcribe(message.id, { groq: client }), 'waiting')
    await message.refresh()
    assert.equal(message.quotaWaitUntil!.toMillis(), since.plus(QUOTA_WAIT_LIMIT).toMillis())
  })

  test('manda a duração ao cliente: espera curta com folga na hora é o dia', async ({ assert }) => {
    /* 12,5 s de áudio, 5300 s sobrando na hora. */
    const message = await processing()
    const { client } = groqLimited('erro_429_dia', { 'retry-after': '1800' })

    assert.equal(await transcribe(message.id, { groq: client }), 'waiting')
  })

  test('de volta da espera, o 429 da hora também vira espera, sem as tentativas da fila', async ({
    assert,
  }) => {
    /* Voltou da espera do dia junto com o lote, e a hora encheu. */
    const since = DateTime.now().minus({ hours: 20 })
    const message = await processing({ durationMs: 750_000, quotaWaitSince: since })
    const { client } = groqLimited('erro_429_hora')
    const before = DateTime.now()

    assert.equal(await transcribe(message.id, { groq: client }), 'waiting')
    await message.refresh()
    assert.equal(message.status, 'processando')
    assert.closeTo(
      message.quotaWaitUntil!.toMillis(),
      before.plus({ seconds: 425 }).toMillis(),
      5_000
    )
    assert.equal(message.quotaWaitSince!.toMillis(), since.toMillis())
  })

  test('de volta da espera, 429 sem retry-after fica com a fila', async ({ assert }) => {
    const message = await processing({
      durationMs: 750_000,
      quotaWaitSince: DateTime.now().minus({ hours: 20 }),
    })
    const { client } = groqLimited('erro_429_hora', { 'retry-after': '' })

    await assert.rejects(() => transcribe(message.id, { groq: client }))
    await message.refresh()
    assert.isNull(message.quotaWaitUntil)
  })

  test('aguardando antes do horário, a Groq não é chamada', async ({ assert }) => {
    const message = await processing({
      quotaWaitUntil: DateTime.now().plus({ hours: 3 }),
      quotaWaitSince: DateTime.now(),
    })
    const { client, calls } = await groqReplying('sucesso')

    assert.equal(await transcribe(message.id, { groq: client }), 'skipped')
    assert.lengthOf(calls, 0)
    await message.refresh()
    assert.equal(message.status, 'processando')
  })

  test('transcrita, a mensagem sai da espera', async ({ assert }) => {
    const message = await processing({ quotaWaitSince: DateTime.now().minus({ days: 1 }) })
    const { client } = await groqReplying('sucesso')

    assert.equal(await transcribe(message.id, { groq: client }), 'transcribed')
    await message.refresh()
    assert.equal(message.status, 'pronta')
    assert.isNull(message.quotaWaitUntil)
    assert.isNull(message.quotaWaitSince)
  })

  test('cota do dia para mensagem já na lixeira não marca espera', async ({ assert }) => {
    const message = await processing()
    const { client } = fakeGroq(async () => {
      await db.from('messages').where('id', message.id).update({ deleted_at: new Date() })
      return groqLimitResponse('erro_429_dia')
    })

    assert.equal(await transcribe(message.id, { groq: client }), 'skipped')
    const row = await db.from('messages').where('id', message.id).first()
    assert.isNull(row.quota_wait_until)
  })

  test('400 vira falhou com o motivo, sem lançar', async ({ assert }) => {
    const message = await processing()
    const { client } = await groqReplying('erro_400', 400)

    assert.equal(await transcribe(message.id, { groq: client }), 'failed')
    await message.refresh()
    assert.equal(message.status, 'falhou')
    assert.equal(message.failureReason, GROQ_REASONS.refused)
    assert.notInclude(message.failureReason!, 'segredo')
  })

  test('resposta malformada vira falhou e não é guardada', async ({ assert }) => {
    const message = await processing()
    const { client } = await groqReplying('malformada')

    assert.equal(await transcribe(message.id, { groq: client }), 'failed')
    await message.refresh()
    assert.equal(message.status, 'falhou')
    assert.equal(message.failureReason, GROQ_REASONS.malformed)
    assert.lengthOf(await db.from('engine_transcripts'), 0)
  })

  test('áudio sem fala vira falhou', async ({ assert }) => {
    const message = await processing()
    const { client } = await groqReplying('silencio')

    assert.equal(await transcribe(message.id, { groq: client }), 'failed')
    await message.refresh()
    assert.equal(message.failureReason, NO_SPEECH)
    assert.lengthOf(await db.from('engine_transcripts'), 1)
  })

  test('resposta tardia, depois de a revisão começar, não escreve no texto', async ({ assert }) => {
    const message = await processing()
    const body = await groqFixture('sucesso')
    /* Enquanto a Groq trabalhava, a mensagem saiu de processando. */
    const { client } = fakeGroq(async () => {
      await setStatus(message.id, 'falhou')
      await db.from('messages').where('id', message.id).update({ status: 'enviada' })
      await db.from('messages').where('id', message.id).update({ status: 'pronta' })
      await setStatus(message.id, 'em_revisao')
      return new Response(body)
    })

    assert.equal(await transcribe(message.id, { groq: client }), 'skipped')
    await message.refresh()
    assert.equal(message.status, 'em_revisao')
    assert.lengthOf(await db.from('segments'), 0)
    /* A resposta fica: já foi paga, e repetir a etapa a reaproveita. */
    assert.lengthOf(await db.from('engine_transcripts'), 1)
  })

  test('resposta tardia para mensagem na lixeira também não escreve', async ({ assert }) => {
    const message = await processing()
    const body = await groqFixture('sucesso')
    const { client } = fakeGroq(async () => {
      await db.from('messages').where('id', message.id).update({ deleted_at: new Date() })
      return new Response(body)
    })

    assert.equal(await transcribe(message.id, { groq: client }), 'skipped')
    assert.lengthOf(await db.from('segments'), 0)
  })

  test('repetir a etapa reaproveita a resposta guardada, sem chamar a Groq', async ({ assert }) => {
    const message = await processing()
    const first = await groqReplying('sucesso')
    const body = await groqFixture('sucesso')
    /* Falha ao gravar os segmentos depois de a resposta ser guardada. */
    const { client } = fakeGroq(async () => {
      await db
        .from('messages')
        .where('id', message.id)
        .update({ status: 'falhou', failure_reason: 'sem progresso' })
      return new Response(body)
    })
    assert.equal(await transcribe(message.id, { groq: client }), 'skipped')
    await setStatus(message.id, 'processando')

    assert.equal(await transcribe(message.id, { groq: first.client }), 'transcribed')
    assert.lengthOf(first.calls, 0)
    assert.lengthOf(await db.from('segments').where('message_id', message.id), 2)
  })

  test('só transcreve processando com convertido', async ({ assert }) => {
    const { client, calls } = await groqReplying('sucesso')
    const ready = await processing({ status: 'pronta' })
    const unprepared = await processing({ convertedKey: null })

    assert.equal(await transcribe(ready.id, { groq: client }), 'skipped')
    assert.equal(await transcribe(unprepared.id, { groq: client }), 'skipped')
    assert.equal(await transcribe(randomUUID(), { groq: client }), 'skipped')
    assert.lengthOf(calls, 0)
  })
})

test.group('job transcribe', (group) => {
  group.teardown(() => rm(app.tmpPath('storage'), { recursive: true, force: true }))

  test('enfileirar de novo a mesma mensagem não cria outro job', async ({ assert }) => {
    const id = randomUUID()
    await Transcribe.enqueue(id)
    await db.transaction((trx) => Transcribe.enqueue(id, trx))
    const jobs = await db.from('queue_jobs')
    assert.lengthOf(jobs, 1)
    assert.deepEqual(JSON.parse(jobs[0].data).payload, { messageId: id })
  })

  test('esgotadas as tentativas, a mensagem em processando vira falhou', async ({ assert }) => {
    const message = await processing()

    const job = new Transcribe()
    job.$hydrate({ messageId: message.id }, {} as never)
    await job.failed()

    await message.refresh()
    assert.equal(message.status, 'falhou')
    assert.equal(message.failureReason, GAVE_UP)
  })
})
