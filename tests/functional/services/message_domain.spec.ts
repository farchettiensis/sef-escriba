import { randomUUID } from 'node:crypto'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import Meeting from '#models/meeting'
import Message from '#models/message'
import Version from '#models/version'
import Segment from '#models/segment'
import EngineTranscript from '#models/engine_transcript'
import { ROLES } from '#models/user'
import { makeUser } from '#tests/helpers'
import { visibleMessages, findVisibleOrFail } from '#services/message_visibility'
import { transition, MessageTransitionConflict } from '#services/message_transition'

async function fixture() {
  const author = await makeUser({ role: 'revisor' })
  const meeting = await Meeting.create({ heldOn: DateTime.fromISO('2026-11-11'), notes: null })
  async function message(overrides: Partial<Message> = {}) {
    return Message.create({
      meetingId: meeting.id,
      title: 'Mensagem',
      originalKey: `mensagens/${randomUUID()}/original.ogg`,
      originalFilename: 'audio.ogg',
      contentType: 'audio/ogg',
      sizeBytes: 1024,
      uploadedBy: author.id,
      ...overrides,
    })
  }
  async function version(record: Message, number = 1) {
    return Version.create({
      messageId: record.id,
      number,
      segments: [{ position: 0, startMs: 0, endMs: 1000, text: 'Texto oficial', confidence: 0.9 }],
      authorId: author.id,
    })
  }
  async function approved() {
    const record = await message({ status: 'em_revisao' })
    const snapshot = await version(record)
    record.approvedVersionId = snapshot.id
    await record.save()
    await transition(record, 'em_revisao', 'aprovada')
    return record
  }
  return { author, meeting, message, version, approved }
}

test.group('domínio das mensagens', () => {
  test('persiste os modelos e os valores iniciais', async ({ assert }) => {
    const { author, meeting, message } = await fixture()
    const record = await message()
    assert.equal(record.status, 'enviando')
    assert.equal(record.draftRevision, 0)
    assert.equal(record.position, 0)
    assert.equal(record.attemptsToday, 0)
    await record.refresh()
    assert.match(record.id, /^[0-9a-f-]{36}$/)
    assert.equal(meeting.heldOn.toISODate(), '2026-11-11')
    assert.equal(record.status, 'enviando')
    assert.equal(record.draftRevision, 0)
    assert.equal(record.attemptsToday, 0)
    assert.equal(record.position, 0)
    assert.isNull(record.approvedVersionId)
    assert.isNull(record.deletedAt)
    const segment = await Segment.create({
      messageId: record.id,
      position: 0,
      startMs: 0,
      endMs: 1000,
      text: 'Texto',
      confidence: 0.75,
    })
    const transcript = await EngineTranscript.create({
      messageId: record.id,
      engine: 'groq-whisper-large-v3',
      payload: { segments: [{ text: 'Texto' }] },
    })
    await segment.refresh()
    await transcript.refresh()
    assert.equal(segment.confidence, 0.75)
    assert.deepEqual(transcript.payload, { segments: [{ text: 'Texto' }] })
    assert.equal(record.uploadedBy, author.id)
  })

  test('criação preserva status e contadores explícitos', async ({ assert }) => {
    const { message } = await fixture()
    const record = await message({
      status: 'falhou',
      position: 2,
      draftRevision: 3,
      attemptsToday: 4,
      attemptsOn: DateTime.fromISO('2026-11-18'),
    })
    assert.equal(record.status, 'falhou')
    assert.equal(record.position, 2)
    assert.equal(record.draftRevision, 3)
    assert.equal(record.attemptsToday, 4)
    await record.refresh()
    assert.equal(record.status, 'falhou')
    assert.equal(record.position, 2)
    assert.equal(record.draftRevision, 3)
    assert.equal(record.attemptsToday, 4)
    assert.equal(record.attemptsOn?.toISODate(), '2026-11-18')
  })

  test('transição preserva alterações pendentes sem salvá-las implicitamente', async ({
    assert,
  }) => {
    const { message } = await fixture()
    const record = await message()
    record.title = 'Título pendente'
    await transition(record, 'enviando', 'enviada')
    const persisted = await Message.findOrFail(record.id)
    assert.equal(persisted.title, 'Mensagem')
    assert.equal(record.$dirty.title, 'Título pendente')
    assert.notProperty(record.$dirty, 'status')
    await record.save()
    await record.refresh()
    assert.equal(record.title, 'Título pendente')
    assert.equal(record.status, 'enviada')
  })

  for (const role of ROLES) {
    test(`visibilidade e 404 de ${role} (C13)`, async ({ assert }) => {
      const { message, approved } = await fixture()
      const user = await makeUser({ role, email: `${role}@example.com` })
      const draft = await message({ status: 'em_revisao' })
      const official = await approved()
      const reopened = await approved()
      await transition(reopened, 'aprovada', 'em_revisao')
      const deleted = await approved()
      deleted.deletedAt = DateTime.now()
      deleted.deletedBy = user.id
      await deleted.save()
      const expected = role === 'leitor' ? [official, reopened] : [draft, official, reopened]
      const trash = role === 'admin' ? [deleted] : []
      for (const [options, ids] of [
        [{}, expected],
        [{ trash: true }, trash],
      ] as const) {
        const visible = await visibleMessages(user, options)
        assert.sameMembers(
          visible.map((row) => row.id),
          ids.map((row) => row.id)
        )
        for (const record of [draft, official, reopened, deleted]) {
          if ((ids as Message[]).includes(record)) {
            const found = await findVisibleOrFail(user, record.id, options)
            assert.equal(found.id, record.id)
          } else {
            await assert.rejects(
              () => findVisibleOrFail(user, record.id, options),
              'Mensagem não encontrada'
            )
          }
        }
      }
      for (const id of ['inválido', randomUUID()]) {
        try {
          await findVisibleOrFail(user, id)
          assert.fail('deveria responder 404')
        } catch (error) {
          assert.equal((error as { status: number }).status, 404)
        }
      }
      user.disabledAt = DateTime.now()
      assert.isEmpty(await visibleMessages(user))
      assert.isEmpty(await visibleMessages(user, { trash: true }))
      await assert.rejects(() => findVisibleOrFail(user, official.id))
    })
  }

  test('transições condicionais recusam uma instância obsoleta e transições inválidas', async ({
    assert,
  }) => {
    const { message } = await fixture()
    const record = await message()
    const stale = await Message.findOrFail(record.id)
    await transition(record, 'enviando', 'enviada')
    assert.equal(record.status, 'enviada')
    assert.notProperty(record.$dirty, 'status')
    await assert.rejects(() => transition(stale, 'enviando', 'enviada'), MessageTransitionConflict)
    await assert.rejects(
      () => transition(record, 'enviada', 'aprovada'),
      'Transição de mensagem inválida'
    )
    await record.refresh()
    assert.equal(record.status, 'enviada')
    await transition(record, 'enviada', 'processando')
    await transition(record, 'processando', 'falhou')
    await transition(record, 'falhou', 'enviada')
    await transition(record, 'enviada', 'processando')
    await transition(record, 'processando', 'pronta')
    await transition(record, 'pronta', 'em_revisao')
    record.deletedAt = DateTime.now()
    await record.save()
    await assert.rejects(
      () => transition(record, 'em_revisao', 'aprovada'),
      MessageTransitionConflict
    )
  })

  test('transição participa da transação de quem chama', async ({ assert }) => {
    const { message } = await fixture()
    const record = await message()
    const trx = await db.transaction()
    record.useTransaction(trx)
    await transition(record, 'enviando', 'enviada')
    await trx.rollback()
    const persisted = await Message.findOrFail(record.id)
    assert.equal(persisted.status, 'enviando')
  })

  test('voltar para revisão preserva a versão aprovada e o instantâneo', async ({ assert }) => {
    const { approved } = await fixture()
    const record = await approved()
    const id = record.approvedVersionId!
    await transition(record, 'aprovada', 'em_revisao')
    await record.refresh()
    assert.equal(record.approvedVersionId, id)
    const version = await Version.findOrFail(id)
    assert.deepEqual(version.segments, [
      { position: 0, startMs: 0, endMs: 1000, text: 'Texto oficial', confidence: 0.9 },
    ])
  })

  test('versões e transcrições são imutáveis no modelo e por SQL (C18, C19)', async ({
    assert,
  }) => {
    const { message, version } = await fixture()
    const record = await message()
    const snapshot = await version(record)
    const transcript = await EngineTranscript.create({
      messageId: record.id,
      engine: 'groq-whisper-large-v3',
      payload: { text: 'Original' },
    })
    snapshot.segments[0].text = 'Mudou'
    transcript.payload.text = 'Mudou'
    await assert.rejects(() => snapshot.save(), 'Registro imutável')
    await assert.rejects(() => transcript.save(), 'Registro imutável')
    await assert.rejects(
      () => Version.query().where('id', snapshot.id).update({ segments: [] }),
      /Versão é imutável/
    )
    await assert.rejects(
      () => db.from('engine_transcripts').where('id', transcript.id).update({ payload: '{}' }),
      /Transcrição de motor é imutável/
    )
    await snapshot.refresh()
    await transcript.refresh()
    assert.equal(snapshot.segments[0].text, 'Texto oficial')
    assert.equal(transcript.payload.text, 'Original')
  })

  test('o banco recusa referências cruzadas e duplicatas', async ({ assert }) => {
    const { meeting, message, version } = await fixture()
    const record = await message()
    const other = await message()
    const snapshot = await version(record)
    await assert.rejects(() => Meeting.create({ heldOn: meeting.heldOn }))
    await assert.rejects(() => version(record))
    await assert.rejects(() =>
      Message.query().where('id', other.id).update({ approvedVersionId: snapshot.id })
    )
    await assert.rejects(() => Message.query().where('id', other.id).update({ status: 'aprovada' }))
    await assert.rejects(() =>
      db.from('messages').where('id', other.id).update({ status: 'desconhecido' })
    )
    await assert.rejects(() => Message.query().where('id', other.id).update({ draftRevision: -1 }))
    await assert.rejects(
      () => Message.query().where('id', other.id).update({ attemptsToday: 1 }),
      /messages_attempts_check/
    )
    await Message.query()
      .where('id', other.id)
      .update({ attemptsToday: 1, attemptsOn: DateTime.fromISO('2026-11-18').toISODate() })
    const payload = { messageId: record.id, engine: 'groq-whisper-large-v3' as const, payload: {} }
    await EngineTranscript.create(payload)
    await assert.rejects(() => EngineTranscript.create(payload))
    const segment = {
      messageId: record.id,
      position: 0,
      startMs: 0,
      endMs: 1,
      text: 'Texto',
      confidence: null,
    }
    await Segment.create(segment)
    await assert.rejects(() => Segment.create(segment))
    await assert.rejects(() => Segment.create({ ...segment, position: 1, startMs: 2 }))
    await assert.rejects(() => Segment.create({ ...segment, position: 1, confidence: 1.1 }))
  })

  test('versões só saem junto com a mensagem (C19)', async ({ assert }) => {
    const { message, version } = await fixture()
    const record = await message({ status: 'em_revisao' })
    const first = await version(record, 1)
    const second = await version(record, 2)
    record.approvedVersionId = second.id
    await record.save()
    for (const snapshot of [first, second]) {
      await assert.rejects(() => snapshot.delete(), /Versão só sai com a mensagem/)
      await assert.rejects(
        () => db.from('versions').where('id', snapshot.id).delete(),
        /Versão só sai com a mensagem/
      )
    }
    assert.lengthOf(await db.from('versions').where('message_id', record.id), 2)
  })

  test('exclusão definitiva remove dependências, inclusive com versão aprovada', async ({
    assert,
  }) => {
    const { approved } = await fixture()
    const record = await approved()
    await EngineTranscript.create({
      messageId: record.id,
      engine: 'groq-whisper-large-v3',
      payload: {},
    })
    await Segment.create({
      messageId: record.id,
      position: 0,
      startMs: 0,
      endMs: 1,
      text: 'Texto',
      confidence: null,
    })
    await record.delete()
    for (const table of ['messages', 'versions', 'engine_transcripts', 'segments']) {
      assert.isEmpty(await db.from(table))
    }
  })
})
