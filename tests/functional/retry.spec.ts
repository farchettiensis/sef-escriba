import { randomUUID } from 'node:crypto'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import Meeting from '#models/meeting'
import Message from '#models/message'
import type { MessageStatus } from '#domain/message_status'
import { convertedKey } from '#domain/audio_formats'
import { RETRIES_PER_DAY } from '#services/retry'
import { REJECTIONS } from '#services/ffmpeg'
import { NO_SPEECH } from '#services/transcription'
import { today } from '#services/uploads'
import { makeAdmin, makeUser } from '#tests/helpers'

/* C10, C13, C18, C22: "tentar de novo" numa mensagem que falhou. */

const revisor = () => makeUser({ email: 'revisor@example.com', role: 'revisor', googleId: 'g-r' })

async function failed(status: MessageStatus = 'falhou', overrides: Partial<Message> = {}) {
  const id = randomUUID()
  const author = await makeUser({ email: `${id}@example.com`, role: 'revisor' })
  const meeting = await Meeting.firstOrCreate(
    { heldOn: DateTime.fromISO('2026-11-11') },
    { notes: null }
  )
  return Message.create({
    id,
    meetingId: meeting.id,
    title: 'Mensagem',
    status,
    failureReason: status === 'falhou' ? 'O serviço de transcrição recusou este áudio.' : null,
    originalKey: `mensagens/${id}/original.ogg`,
    originalFilename: 'audio.ogg',
    contentType: 'audio/ogg',
    sizeBytes: 1024,
    uploadedBy: author.id,
    convertedKey: convertedKey(id),
    durationMs: 2000,
    ...overrides,
  })
}

const url = (id: string) => `/mensagens/${id}/tentar-de-novo`

test.group('tentar de novo (C22)', () => {
  test('limpa a espera pela cota do dia (#41)', async ({ client, assert }) => {
    const user = await revisor()
    const message = await failed('falhou', {
      quotaWaitUntil: DateTime.now().plus({ hours: 2 }),
      quotaWaitSince: DateTime.now().minus({ days: 3 }),
    })

    const response = await client.post(url(message.id)).loginAs(user).withCsrfToken()
    response.assertStatus(200)

    await message.refresh()
    assert.equal(message.status, 'enviada')
    assert.isNull(message.quotaWaitUntil)
    assert.isNull(message.quotaWaitSince)
  })

  test('volta para enviada, conta a tentativa, audita e enfileira o preparo', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const message = await failed()

    const response = await client.post(url(message.id)).loginAs(user).withCsrfToken()
    response.assertStatus(200)
    response.assertBodyContains({ id: message.id, status: 'enviada', tentativasHoje: 1 })

    await message.refresh()
    assert.equal(message.status, 'enviada')
    assert.isNull(message.failureReason)
    assert.isNull(message.convertedKey)
    assert.equal(message.attemptsToday, 1)
    assert.equal(message.attemptsOn!.toISODate(), today())

    const events = await db.from('audit_events').where('action', 'message_retried')
    assert.lengthOf(events, 1)
    assert.equal(events[0].actor_id, user.id)
    assert.equal(events[0].subject_id, message.id)

    const jobs = await db.from('queue_jobs')
    assert.lengthOf(jobs, 1)
    assert.equal(JSON.parse(jobs[0].data).name, 'prepare_audio')
    assert.deepEqual(JSON.parse(jobs[0].data).payload, { messageId: message.id })
  })

  test(`até ${RETRIES_PER_DAY} por mensagem por dia`, async ({ client, assert }) => {
    const user = await revisor()
    const message = await failed()
    const fail = () => db.from('messages').where('id', message.id).update({ status: 'falhou' })

    for (let attempt = 1; attempt <= RETRIES_PER_DAY; attempt++) {
      await fail()
      const response = await client.post(url(message.id)).loginAs(user).withCsrfToken()
      response.assertStatus(200)
      response.assertBodyContains({ tentativasHoje: attempt })
      /* O preparo terminaria e liberaria a deduplicação. */
      await db.from('queue_jobs').delete()
    }

    await fail()
    const refused = await client.post(url(message.id)).loginAs(user).withCsrfToken()
    refused.assertStatus(429)
    await message.refresh()
    assert.equal(message.status, 'falhou')
    assert.equal(message.attemptsToday, RETRIES_PER_DAY)
    assert.lengthOf(await db.from('queue_jobs'), 0)
    assert.lengthOf(
      await db.from('audit_events').where('action', 'message_retried'),
      RETRIES_PER_DAY
    )
  })

  test('outro dia começa a contar de novo', async ({ client, assert }) => {
    const user = await revisor()
    const message = await failed('falhou', {
      attemptsToday: RETRIES_PER_DAY,
      attemptsOn: DateTime.fromISO('2026-01-01'),
    })

    const response = await client.post(url(message.id)).loginAs(user).withCsrfToken()
    response.assertStatus(200)
    response.assertBodyContains({ tentativasHoje: 1 })
    await message.refresh()
    assert.equal(message.attemptsToday, 1)
    assert.equal(message.attemptsOn!.toISODate(), today())
  })

  test('só em falhou; na lixeira ou inexistente, 404', async ({ client, assert }) => {
    const user = await makeAdmin()
    for (const status of ['enviada', 'processando', 'pronta'] as const) {
      const message = await failed(status)
      const response = await client.post(url(message.id)).loginAs(user).withCsrfToken()
      response.assertStatus(409)
      await message.refresh()
      assert.equal(message.status, status)
    }

    const trashed = await failed('falhou', { deletedAt: DateTime.now() })
    const gone = await client.post(url(trashed.id)).loginAs(user).withCsrfToken()
    gone.assertStatus(404)

    const missing = await client.post(url(randomUUID())).loginAs(user).withCsrfToken()
    missing.assertStatus(404)

    assert.lengthOf(await db.from('audit_events').where('action', 'message_retried'), 0)
    assert.lengthOf(await db.from('queue_jobs'), 0)
  })

  test('leitor não tenta de novo', async ({ client, assert }) => {
    const leitor = await makeUser({ email: 'leitor@example.com', role: 'leitor', googleId: 'g-l' })
    const message = await failed()

    const response = await client.post(url(message.id)).loginAs(leitor).withCsrfToken()
    response.assertStatus(403)
    await message.refresh()
    assert.equal(message.status, 'falhou')
  })

  test('motivo que repetir não resolve: recusa sem gastar tentativa nem enfileirar', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    for (const reason of [REJECTIONS.tooLong, NO_SPEECH]) {
      const message = await failed('falhou', { failureReason: reason })
      const response = await client.post(url(message.id)).loginAs(user).withCsrfToken()
      response.assertStatus(422)
      response.assertBodyContains({ erro: 'Tentar de novo não resolve.' })
      await message.refresh()
      assert.equal(message.status, 'falhou')
      assert.equal(message.attemptsToday, 0)
    }
    assert.lengthOf(await db.from('queue_jobs'), 0)
  })
})
