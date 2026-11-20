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
import Transcribe from '#jobs/transcribe'
import {
  QUOTA_GAVE_UP,
  TIMED_OUT,
  failStuck,
  requeueQuotaWaits,
  requeueWaiting,
  sweep,
} from '#services/sweep'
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

    assert.deepEqual(await failStuck(), { timedOut: 1, quotaGaveUp: 0 })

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
    const result = await sweep({
      prepare: async (id) => {
        if (id === broken.id) throw new Error('fila fora do ar')
        enqueued.push(id)
      },
      transcribe: async () => {},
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

    const result = await sweep({
      prepare: (id, trx) => PrepareAudio.enqueue(id, trx),
      transcribe: (id, trx) => Transcribe.enqueue(id, trx),
    })
    assert.deepEqual(result, {
      timedOut: 0,
      quotaGaveUp: 0,
      requeued: 2,
      requeueFailed: 0,
      quotaRequeued: 0,
      quotaRequeueFailed: 0,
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

    const result = await sweep({ prepare: async () => {}, transcribe: async () => {} })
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

/* #41: mensagens aguardando a cota do dia da Groq. */
test.group('varredura: espera pela cota do dia', (group) => {
  group.teardown(() => rm(app.tmpPath('storage'), { recursive: true, force: true }))

  const ago = (hours: number) => DateTime.now().minus({ hours })
  const ahead = (hours: number) => DateTime.now().plus({ hours })

  test('aguardando não vai para falhou pelas 2 horas sem progresso', async ({ assert }) => {
    const message = await messages()
    const waiting = await message('processando', 600, {
      quotaWaitUntil: ahead(5),
      quotaWaitSince: ago(10),
    })

    assert.deepEqual(await failStuck(), { timedOut: 0, quotaGaveUp: 0 })
    await waiting.refresh()
    assert.equal(waiting.status, 'processando')
  })

  test('aguardando há mais de 3 dias vai para falhou, com o motivo', async ({ assert }) => {
    const message = await messages()
    const old = await message('processando', 600, {
      quotaWaitUntil: ahead(5),
      quotaWaitSince: ago(73),
    })
    const recent = await message('processando', 600, {
      quotaWaitUntil: ahead(5),
      quotaWaitSince: ago(71),
    })
    const trashed = await message('processando', 600, {
      quotaWaitUntil: ahead(5),
      quotaWaitSince: ago(100),
      deletedAt: DateTime.now(),
    })

    assert.deepEqual(await failStuck(), { timedOut: 0, quotaGaveUp: 1 })

    await old.refresh()
    assert.equal(old.status, 'falhou')
    assert.equal(old.failureReason, QUOTA_GAVE_UP)
    assert.isNull(old.quotaWaitUntil)
    for (const record of [recent, trashed]) {
      await record.refresh()
      assert.equal(record.status, 'processando')
    }
  })

  test('de volta à fila depois de 3 dias, a transcrição em curso não é derrubada', async ({
    assert,
  }) => {
    const message = await messages()
    /* Voltou da espera há 10 minutos; a espera tinha começado há 73 horas. */
    const running = await message('processando', 10, { quotaWaitSince: ago(73) })

    assert.deepEqual(await failStuck(), { timedOut: 0, quotaGaveUp: 0 })
    await running.refresh()
    assert.equal(running.status, 'processando')
  })

  test('as vencidas voltam para a fila, na ordem de envio, sem ninguém agir', async ({
    assert,
  }) => {
    const message = await messages()
    const second = await message('processando', 300, {
      quotaWaitUntil: ago(1),
      quotaWaitSince: ago(20),
    })
    const first = await message('processando', 400, {
      quotaWaitUntil: ago(0.5),
      quotaWaitSince: ago(20),
    })
    const notYet = await message('processando', 500, {
      quotaWaitUntil: ahead(1),
      quotaWaitSince: ago(20),
    })
    const trashed = await message('processando', 600, {
      quotaWaitUntil: ago(1),
      quotaWaitSince: ago(20),
      deletedAt: DateTime.now(),
    })
    await message('processando', 600)

    const enqueued: string[] = []
    assert.deepEqual(
      await requeueQuotaWaits(async (id) => {
        enqueued.push(id)
      }),
      { requeued: 2, failed: 0 }
    )
    assert.deepEqual(enqueued, [first.id, second.id])

    for (const record of [first, second]) {
      await record.refresh()
      assert.equal(record.status, 'processando')
      assert.isNull(record.quotaWaitUntil)
      /* O início da espera fica, para o teto de 3 dias. */
      assert.isNotNull(record.quotaWaitSince)
      assert.isAbove(record.updatedAt.toMillis(), ago(0.1).toMillis())
    }
    await notYet.refresh()
    assert.isNotNull(notYet.quotaWaitUntil)
    await trashed.refresh()
    assert.isNotNull(trashed.quotaWaitUntil)

    /* De volta à fila, as 2 horas contam de agora. */
    await failStuck()
    for (const record of [first, second]) {
      await record.refresh()
      assert.equal(record.status, 'processando')
    }
  })

  test('se a fila falha, a mensagem continua aguardando', async ({ assert }) => {
    const message = await messages()
    const due = await message('processando', 300, {
      quotaWaitUntil: ago(1),
      quotaWaitSince: ago(20),
    })

    assert.deepEqual(
      await requeueQuotaWaits(async () => {
        throw new Error('fila fora do ar')
      }),
      { requeued: 0, failed: 1 }
    )
    await due.refresh()
    assert.isNotNull(due.quotaWaitUntil)
  })

  test('o job da varredura põe a vencida na fila da transcrição', async ({ assert }) => {
    const message = await messages()
    const due = await message('processando', 300, {
      quotaWaitUntil: ago(1),
      quotaWaitSince: ago(20),
    })

    await new Sweep().execute()

    const jobs = await db.from('queue_jobs')
    assert.deepEqual(
      jobs.map((job) => job.dedup_id),
      [`transcribe::${due.id}`]
    )
  })
})
