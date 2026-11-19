import { rm } from 'node:fs/promises'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import app from '@adonisjs/core/services/app'
import ace from '@adonisjs/core/services/ace'
import db from '@adonisjs/lucid/services/db'
import drive from '@adonisjs/drive/services/main'
import env from '#start/env'
import Message from '#models/message'
import { MAX_AUDIO_BYTES } from '#domain/audio_formats'
import audioStorage from '#services/audio_storage'
import { startUpload, today } from '#services/uploads'
import { UPLOADS_PER_DAY } from '#start/limiter'
import { makeAdmin, makeUser } from '#tests/helpers'
import UploadsCleanup from '../../commands/uploads_cleanup.js'

/*
 * C9, C14, C15, C22. O fluxo inteiro pelas rotas locais (ADR 0010): pedir a
 * URL, mandar o arquivo como o navegador mandaria, confirmar.
 */

const BASE = `http://${env.get('HOST')}:${env.get('PORT')}`
const AUDIO = Buffer.from('OggS não é áudio de verdade, mas o tamanho confere')
const WHATSAPP = 'WhatsApp Audio 2024-03-09 at 20.15.31.opus'

function makeRevisor(email = 'revisor@example.com') {
  return makeUser({ email, role: 'revisor', googleId: `google-${email}` })
}

type Body = { nome?: unknown; tamanho?: unknown; dataReuniao?: unknown }

function request(overrides: Body = {}): Body {
  return { nome: WHATSAPP, tamanho: AUDIO.length, dataReuniao: '2024-03-09', ...overrides }
}

function put(url: string, body: Buffer, type: string) {
  return fetch(`${BASE}${url}`, { method: 'PUT', body, headers: { 'content-type': type } })
}

test.group('envio (C15)', (group) => {
  group.teardown(() => rm(app.tmpPath('storage'), { recursive: true, force: true }))

  test('pede a URL, envia, confirma: a mensagem vai para enviada', async ({ client, assert }) => {
    const revisor = await makeRevisor()

    const created = await client
      .post('/enviar/arquivos')
      .json(request())
      .loginAs(revisor)
      .withCsrfToken()
    created.assertStatus(201)
    const { id, url, contentType } = created.body()
    assert.equal(contentType, 'audio/ogg')
    assert.match(url, new RegExp(`^/arquivos/local/mensagens/${id}/original\\.opus\\?`))
    assert.notInclude(url, 'WhatsApp')

    const message = await Message.findOrFail(id)
    assert.equal(message.status, 'enviando')
    assert.equal(message.title, 'WhatsApp Audio 2024-03-09 at 20.15.31')
    assert.equal(message.originalFilename, WHATSAPP)
    assert.equal(message.uploadedBy, revisor.id)
    assert.equal(message.sizeBytes, AUDIO.length)
    assert.equal(message.position, 0)
    const meeting = await db.from('meetings').where('id', message.meetingId).firstOrFail()
    assert.equal(DateTime.fromJSDate(meeting.held_on).toISODate(), '2024-03-09')

    const sent = await put(url, AUDIO, contentType)
    assert.equal(sent.status, 200)

    const confirmed = await client
      .post(`/enviar/arquivos/${id}/confirmar`)
      .loginAs(revisor)
      .withCsrfToken()
    confirmed.assertStatus(200)
    confirmed.assertBodyContains({ id, status: 'enviada' })

    await message.refresh()
    assert.equal(message.status, 'enviada')
    assert.isString(message.originalEtag)

    /* O preparo entrou na fila junto com a confirmação, levando só o id (C18). */
    const jobs = await db.from('queue_jobs')
    assert.lengthOf(jobs, 1)
    assert.equal(jobs[0].dedup_id, `prepare_audio::${id}`)
    assert.deepEqual(JSON.parse(jobs[0].data).payload, { messageId: id })

    const event = await db.from('audit_events').where('action', 'message_uploaded').firstOrFail()
    assert.equal(event.actor_id, revisor.id)
    assert.equal(event.subject_id, id)
    assert.notInclude(JSON.stringify(event.data), 'WhatsApp')

    /* A resposta se perdeu e a página confirma de novo: nada muda, nem a auditoria. */
    const again = await client
      .post(`/enviar/arquivos/${id}/confirmar`)
      .loginAs(revisor)
      .withCsrfToken()
    again.assertStatus(200)
    again.assertBodyContains({ id, status: 'enviada' })
    assert.lengthOf(await db.from('audit_events').where('action', 'message_uploaded'), 1)
    assert.lengthOf(await db.from('queue_jobs'), 1)
  })

  test('confirmação depois do prazo não vale; a limpeza leva o envio', async ({
    client,
    assert,
  }) => {
    const revisor = await makeRevisor()
    const created = await client
      .post('/enviar/arquivos')
      .json(request())
      .loginAs(revisor)
      .withCsrfToken()
    const { id, url, contentType } = created.body()
    await put(url, AUDIO, contentType)
    await db
      .from('messages')
      .where('id', id)
      .update({ created_at: DateTime.now().minus({ hours: 2 }).toJSDate() })

    const response = await client
      .post(`/enviar/arquivos/${id}/confirmar`)
      .loginAs(revisor)
      .withCsrfToken()
    response.assertStatus(404)
    const message = await Message.findOrFail(id)
    assert.equal(message.status, 'enviando')
  })

  test('envios da mesma data vão para a mesma reunião, em ordem', async ({ client, assert }) => {
    const admin = await makeAdmin()
    const ids: string[] = []
    for (const nome of ['a.mp3', 'b.m4a']) {
      const response = await client
        .post('/enviar/arquivos')
        .json(request({ nome }))
        .loginAs(admin)
        .withCsrfToken()
      response.assertStatus(201)
      ids.push(response.body().id)
    }
    const [first, second] = await Promise.all(ids.map((id) => Message.findOrFail(id)))
    assert.equal(first.meetingId, second.meetingId)
    assert.deepEqual([first.position, second.position], [0, 1])
    assert.equal(second.contentType, 'audio/mp4')
    assert.lengthOf(await db.from('meetings'), 1)
  })

  test('confirmar sem o arquivo descarta a mensagem', async ({ client, assert }) => {
    const revisor = await makeRevisor()
    const created = await client
      .post('/enviar/arquivos')
      .json(request())
      .loginAs(revisor)
      .withCsrfToken()
    const { id } = created.body()

    const response = await client
      .post(`/enviar/arquivos/${id}/confirmar`)
      .loginAs(revisor)
      .withCsrfToken()
    response.assertStatus(422)
    response.assertBodyContains({ erro: 'Chegou incompleto e foi descartado.' })
    assert.isNull(await Message.find(id))
    assert.isNull(await db.from('audit_events').where('action', 'message_uploaded').first())
    assert.lengthOf(await db.from('queue_jobs'), 0)
  })

  test('confirmar com tamanho diferente apaga o objeto e a mensagem', async ({
    client,
    assert,
  }) => {
    const revisor = await makeRevisor()
    const created = await client
      .post('/enviar/arquivos')
      .json(request())
      .loginAs(revisor)
      .withCsrfToken()
    const message = await Message.findOrFail(created.body().id)
    /* Um objeto menor do que o declarado, como se o PUT tivesse sido outro. */
    await drive.use().put(message.originalKey, AUDIO.subarray(1))

    const response = await client
      .post(`/enviar/arquivos/${message.id}/confirmar`)
      .loginAs(revisor)
      .withCsrfToken()
    response.assertStatus(422)
    assert.isNull(await Message.find(message.id))
    assert.deepEqual(await audioStorage.inspect(message.originalKey), { exists: false })
  })

  test('só quem enviou confirma', async ({ client, assert }) => {
    const revisor = await makeRevisor()
    const other = await makeRevisor('outro@example.com')
    const created = await client
      .post('/enviar/arquivos')
      .json(request())
      .loginAs(revisor)
      .withCsrfToken()
    const { id, url, contentType } = created.body()
    await put(url, AUDIO, contentType)

    const response = await client
      .post(`/enviar/arquivos/${id}/confirmar`)
      .loginAs(other)
      .withCsrfToken()
    response.assertStatus(404)
    const message = await Message.findOrFail(id)
    assert.equal(message.status, 'enviando')
  })

  test('recusa formato, tamanho e data, sem gastar o limite do dia', async ({ client, assert }) => {
    const revisor = await makeRevisor()
    const cases: [Body, string][] = [
      [{ nome: 'ata.pdf' }, 'Formato não aceito'],
      [{ nome: 'sem-extensao' }, 'Formato não aceito'],
      [{ tamanho: MAX_AUDIO_BYTES + 1 }, 'Maior que 100 MB'],
      [{ tamanho: 0 }, 'Maior que 100 MB'],
      [{ dataReuniao: DateTime.now().plus({ days: 2 }).toISODate() }, 'Data inválida'],
      [{ dataReuniao: '2024-02-30' }, 'Data inválida'],
      [{ tamanho: '10' }, 'Pedido inválido'],
      [{ dataReuniao: 'ontem' }, 'Pedido inválido'],
    ]
    for (const [overrides, erro] of cases) {
      const response = await client
        .post('/enviar/arquivos')
        .json(request(overrides))
        .loginAs(revisor)
        .withCsrfToken()
      response.assertStatus(422)
      response.assertBodyContains({ erro })
    }
    assert.lengthOf(await db.from('messages'), 0)
    assert.lengthOf(await db.from('rate_limits'), 0)
  })

  test(`limite de ${UPLOADS_PER_DAY} envios por pessoa por dia (C22)`, async ({
    client,
    assert,
  }) => {
    const revisor = await makeRevisor()
    const other = await makeRevisor('outro@example.com')
    for (let i = 0; i < UPLOADS_PER_DAY; i++) {
      const response = await client
        .post('/enviar/arquivos')
        .json(request({ nome: `audio-${i}.mp3` }))
        .loginAs(revisor)
        .withCsrfToken()
      response.assertStatus(201)
    }

    const refused = await client
      .post('/enviar/arquivos')
      .json(request())
      .loginAs(revisor)
      .withCsrfToken()
    refused.assertStatus(429)
    refused.assertBodyContains({ erro: 'Limite do dia atingido' })
    assert.match(refused.body().detalhe, /Tente de novo em \d+ horas?\./)
    assert.lengthOf(await db.from('messages'), UPLOADS_PER_DAY)

    const fromOther = await client
      .post('/enviar/arquivos')
      .json(request())
      .loginAs(other)
      .withCsrfToken()
    fromOther.assertStatus(201)
  })

  test('em produção sem S3, a página explica e os pedidos respondem 503', async ({
    client,
    assert,
  }) => {
    const revisor = await makeRevisor()
    const created = await client
      .post('/enviar/arquivos')
      .json(request())
      .loginAs(revisor)
      .withCsrfToken()

    const previous = env.get('NODE_ENV')
    env.set('NODE_ENV', 'production')
    try {
      const page = await client.get('/enviar').loginAs(revisor)
      page.assertStatus(200)
      page.assertTextIncludes('O envio está desligado por enquanto.')
      assert.notInclude(page.text(), '/js/enviar.js')

      const store = await client
        .post('/enviar/arquivos')
        .json(request())
        .loginAs(revisor)
        .withCsrfToken()
      store.assertStatus(503)

      const confirm = await client
        .post(`/enviar/arquivos/${created.body().id}/confirmar`)
        .loginAs(revisor)
        .withCsrfToken()
      confirm.assertStatus(503)
    } finally {
      env.set('NODE_ENV', previous)
    }
  })
})

test.group('envio: papéis (C14)', () => {
  test('leitor recebe 403 na página e nos pedidos', async ({ client, assert }) => {
    const leitor = await makeUser({ role: 'leitor', googleId: 'g-leitor' })
    const revisor = await makeRevisor()
    const { message } = await startUpload(revisor, {
      filename: 'a.mp3',
      size: 10,
      heldOn: today(),
      extension: 'mp3',
    })

    const page = await client.get('/enviar').loginAs(leitor)
    page.assertStatus(403)
    const store = await client
      .post('/enviar/arquivos')
      .json(request())
      .loginAs(leitor)
      .withCsrfToken()
    store.assertStatus(403)
    const confirm = await client
      .post(`/enviar/arquivos/${message.id}/confirmar`)
      .loginAs(leitor)
      .withCsrfToken()
    confirm.assertStatus(403)
    assert.lengthOf(await db.from('messages'), 1)
  })

  test('revisor vê a página e o link no topo; leitor não vê o link', async ({ client, assert }) => {
    const revisor = await makeRevisor()
    const page = await client.get('/enviar').loginAs(revisor)
    page.assertStatus(200)
    page.assertTextIncludes('Arraste os áudios para cá')
    /* Os textos de recusa chegam à página como JSON legível pelo navegador. */
    const attribute = /data-recusas="([^"]*)"/.exec(page.text())![1]
    const decoded = attribute
      .replaceAll('&quot;', '"')
      .replaceAll('&#39;', "'")
      .replaceAll('&amp;', '&')
    assert.equal(JSON.parse(decoded).tamanho.erro, 'Maior que 100 MB')
    page.assertTextIncludes('href="/enviar"')

    const leitor = await makeUser({ role: 'leitor', googleId: 'g-leitor' })
    const home = await client.get('/').loginAs(leitor)
    assert.notInclude(home.text(), 'href="/enviar"')
  })

  test('sem CSRF, o pedido é recusado', async ({ client, assert }) => {
    const revisor = await makeRevisor()
    const response = await client
      .post('/enviar/arquivos')
      .json(request())
      .header('accept', 'application/json')
      .loginAs(revisor)
    response.assertStatus(403)
    assert.lengthOf(await db.from('messages'), 0)
  })
})

test.group('uploads:cleanup (C15)', (group) => {
  group.each.setup(() => {
    ace.ui.switchMode('raw')
    return () => ace.ui.switchMode('normal')
  })
  group.teardown(() => rm(app.tmpPath('storage'), { recursive: true, force: true }))

  async function upload(user: Awaited<ReturnType<typeof makeRevisor>>, ageHours: number) {
    const { message } = await startUpload(user, {
      filename: 'a.mp3',
      size: AUDIO.length,
      heldOn: today(),
      extension: 'mp3',
    })
    await drive.use().put(message.originalKey, AUDIO)
    await db
      .from('messages')
      .where('id', message.id)
      .update({ created_at: DateTime.now().minus({ hours: ageHours }).toJSDate() })
    return message
  }

  test('descarta enviando com mais de um dia, com o objeto', async ({ assert }) => {
    const revisor = await makeRevisor()
    const stale = await upload(revisor, 25)
    const fresh = await upload(revisor, 2)
    const sent = await upload(revisor, 48)
    await db.from('messages').where('id', sent.id).update({ status: 'enviada' })

    const command = await ace.create(UploadsCleanup, [])
    await command.exec()
    command.assertSucceeded()
    command.assertLogMatches(/envios descartados: 1/)

    assert.isNull(await Message.find(stale.id))
    assert.deepEqual(await audioStorage.inspect(stale.originalKey), { exists: false })
    assert.isNotNull(await Message.find(fresh.id))
    assert.isNotNull(await Message.find(sent.id))
    assert.containSubset(await audioStorage.inspect(sent.originalKey), {
      exists: true,
      size: AUDIO.length,
    })
  })

  test('uma falha ao apagar não para os outros descartes', async ({ assert }) => {
    const revisor = await makeRevisor()
    const broken = await upload(revisor, 50)
    const stale = await upload(revisor, 30)
    const disk = drive.use()
    const original = disk.delete.bind(disk)
    disk.delete = async (key: string) => {
      if (key === broken.originalKey) throw new Error('falha simulada')
      return original(key)
    }
    try {
      const command = await ace.create(UploadsCleanup, [])
      await command.exec()
      command.assertFailed()
      command.assertLogMatches(/envios descartados: 1/)
    } finally {
      disk.delete = original
    }
    assert.isNotNull(await Message.find(broken.id))
    assert.isNull(await Message.find(stale.id))
  })

  test('sem o objeto, descarta a mensagem do mesmo jeito', async ({ assert }) => {
    const revisor = await makeRevisor()
    const stale = await upload(revisor, 30)
    await drive.use().delete(stale.originalKey)

    const command = await ace.create(UploadsCleanup, [])
    await command.exec()
    command.assertSucceeded()
    assert.isNull(await Message.find(stale.id))
  })
})
