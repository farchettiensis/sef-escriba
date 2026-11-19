import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import Meeting from '#models/meeting'
import Message from '#models/message'
import type { MessageStatus } from '#domain/message_status'
import PrepareAudio from '#jobs/prepare_audio'
import Sweep from '#jobs/sweep'
import { TIMED_OUT, failStuck, requeueWaiting, sweep } from '#services/sweep'
import { makeUser } from '#tests/helpers'

/* C15, C18: a varredura de hora em hora do worker. */

async function messages() {
  const author = await makeUser({ role: 'revisor' })
  const meeting = await Meeting.create({ heldOn: DateTime.fromISO('2026-11-11'), notes: null })
  return async (status: MessageStatus, minutesAgo: number, overrides: Partial<Message> = {}) => {
    const id = randomUUID()
    const record = await Message.create({
      id,
      meetingId: meeting.id,
      title: 'Mensagem',
      status,
      originalKey: `mensagens/${id}/original.ogg`,
      originalFilename: 'audio.ogg',
      contentType: 'audio/ogg',
      sizeBytes: 1024,
      uploadedBy: author.id,
      ...overrides,
    })
    const when = DateTime.now().minus({ minutes: minutesAgo }).toJSDate()
    await db.from('messages').where('id', id).update({ updated_at: when, created_at: when })
    return record
  }
}

test.group('varredura', (group) => {
  group.teardown(() => rm(app.tmpPath('storage'), { recursive: true, force: true }))

  test('processando sem progresso há 2 horas vira falhou; o resto fica', async ({ assert }) => {
    const message = await messages()
    const stuck = await message('processando', 121)
    const working = await message('processando', 119)
    const ready = await message('pronta', 600)
    const trashed = await message('processando', 600, { deletedAt: DateTime.now() })

    assert.equal(await failStuck(), 1)

    await stuck.refresh()
    assert.equal(stuck.status, 'falhou')
    assert.equal(stuck.failureReason, TIMED_OUT)
    for (const [record, status] of [
      [working, 'processando'],
      [ready, 'pronta'],
      [trashed, 'processando'],
    ] as const) {
      await record.refresh()
      assert.equal(record.status, status)
    }
  })

  test('enviada parada há 10 minutos volta para a fila', async ({ assert }) => {
    const message = await messages()
    const waiting = await message('enviada', 11)
    await message('enviada', 2)
    await message('enviada', 60, { deletedAt: DateTime.now() })
    await message('processando', 60)

    const enqueued: string[] = []
    assert.deepEqual(
      await requeueWaiting(async (id) => {
        enqueued.push(id)
      }),
      { requeued: 1, failed: 0 }
    )
    assert.deepEqual(enqueued, [waiting.id])
  })

  test('uma falha ao enfileirar não para a varredura', async ({ assert }) => {
    const message = await messages()
    const broken = await message('enviada', 30)
    const fine = await message('enviada', 20)
    const stale = await message('enviando', 25 * 60)

    const enqueued: string[] = []
    const result = await sweep(async (id) => {
      if (id === broken.id) throw new Error('fila fora do ar')
      enqueued.push(id)
    })
    assert.containSubset(result, { requeued: 1, requeueFailed: 1, discarded: 1 })
    assert.deepEqual(enqueued, [fine.id])
    assert.isNull(await Message.find(stale.id))
  })

  test('com a fila de verdade, a mensagem que ainda tem job não ganha outro', async ({
    assert,
  }) => {
    const message = await messages()
    const lost = await message('enviada', 30)
    const queued = await message('enviada', 30)
    await PrepareAudio.enqueue(queued.id)

    const result = await sweep((id) => PrepareAudio.enqueue(id))
    assert.deepEqual(result, {
      timedOut: 0,
      requeued: 2,
      requeueFailed: 0,
      discarded: 0,
      discardFailed: 0,
    })

    const jobs = await db.from('queue_jobs').orderBy('dedup_id')
    assert.sameMembers(
      jobs.map((job) => job.dedup_id),
      [`prepare_audio::${lost.id}`, `prepare_audio::${queued.id}`]
    )
  })

  test('descarta envios em enviando há mais de um dia (uploads:cleanup)', async ({ assert }) => {
    const message = await messages()
    const stale = await message('enviando', 25 * 60)

    const result = await sweep(async () => {})
    assert.equal(result.discarded, 1)
    assert.isNull(await Message.find(stale.id))
  })

  test('o job roda a varredura', async ({ assert }) => {
    const message = await messages()
    const stuck = await message('processando', 180)
    await new Sweep().execute()
    await stuck.refresh()
    assert.equal(stuck.status, 'falhou')
  })
})
