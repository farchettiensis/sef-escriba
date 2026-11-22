import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import drive from '@adonisjs/drive/services/main'
import Message from '#models/message'
import Meeting from '#models/meeting'
import PrepareAudio from '#jobs/prepare_audio'
import { manageMessage } from '#services/message_management'
import DeleteMessageAudio from '#jobs/delete_message_audio'
import { makeAdmin, makeMessage, makeUser } from '#tests/helpers'

const reviewer = () => makeUser({ email: 'revisor@example.com', role: 'revisor' })

test.group('renomear e lixeira (C10, C24)', () => {
  test('renomear muda título e reunião só da mensagem e audita apenas ids', async ({
    client,
    assert,
  }) => {
    const user = await reviewer()
    const message = await makeMessage()
    const other = await makeMessage()
    const response = await client
      .post(`/mensagens/${message.id}/renomear`)
      .loginAs(user)
      .withCsrfToken()
      .form({ titulo: 'Título novo', dataReuniao: '2026-10-21' })
      .redirects(0)
    response.assertStatus(302)
    await message.refresh()
    assert.equal(message.title, 'Título novo')
    const meeting = await Meeting.findOrFail(message.meetingId)
    assert.equal(meeting.heldOn.toISODate(), '2026-10-21')
    await other.refresh()
    assert.notEqual(other.meetingId, meeting.id)
    const event = await db.from('audit_events').where('action', 'message_renamed').firstOrFail()
    assert.equal(event.subject_id, message.id)
    assert.equal(event.actor_id, user.id)
    assert.deepEqual(event.data, {})
  })

  test('valida título e data antes de gravar', async ({ client, assert }) => {
    const message = await makeMessage()
    const user = await reviewer()
    for (const form of [
      { titulo: '', dataReuniao: '2026-10-21' },
      { titulo: 'x'.repeat(121), dataReuniao: '2026-10-21' },
      { titulo: 'Novo', dataReuniao: '2026-02-30' },
      { titulo: 'Novo', dataReuniao: '2099-01-01' },
    ]) {
      const response = await client
        .post(`/mensagens/${message.id}/renomear`)
        .loginAs(user)
        .withCsrfToken()
        .form(form)
      response.assertStatus(422)
      response.assertTextIncludes('role="alert"')
      response.assertTextIncludes('Salvar alterações')
    }
    await message.refresh()
    assert.equal(message.title, 'Mensagem')
  })

  test('revisor exclui; ninguém lê excluída; só admin lista e restaura', async ({
    client,
    assert,
  }) => {
    const user = await reviewer()
    const admin = await makeAdmin()
    const reader = await makeUser({ email: 'leitor@example.com' })
    const message = await makeMessage({ approved: ['Texto'], status: 'aprovada' })
    const response = await client
      .post(`/mensagens/${message.id}/excluir`)
      .loginAs(user)
      .withCsrfToken()
      .redirects(0)
    response.assertStatus(302)
    await message.refresh()
    assert.isNotNull(message.deletedAt)
    assert.equal(message.deletedBy, user.id)
    for (const person of [user, reader, admin]) {
      const response1 = await client.get(`/mensagens/${message.id}`).loginAs(person)
      response1.assertStatus(404)
    }
    for (const person of [user, reader]) {
      const response2 = await client.get('/admin/lixeira').loginAs(person)
      response2.assertStatus(403)
      const response5 = await client
        .post(`/admin/lixeira/${message.id}/restaurar`)
        .loginAs(person)
        .withCsrfToken()

      response5.assertStatus(403)
      const response6 = await client
        .post(`/admin/lixeira/${message.id}/excluir-de-vez`)
        .loginAs(person)
        .withCsrfToken()

      response6.assertStatus(403)
    }
    const response3 = await client.get('/admin/lixeira').loginAs(admin)
    response3.assertTextIncludes(message.title)
    const response7 = await client
      .post(`/admin/lixeira/${message.id}/restaurar`)
      .loginAs(admin)
      .withCsrfToken()
      .redirects(0)

    response7.assertStatus(302)
    await message.refresh()
    assert.isNull(message.deletedAt)
    assert.isNull(message.deletedBy)
    const response4 = await client.get(`/mensagens/${message.id}`).loginAs(reader)
    response4.assertStatus(200)
    for (const action of ['message_deleted', 'message_restored']) {
      const event = await db.from('audit_events').where('action', action).firstOrFail()
      assert.equal(event.subject_id, message.id)
      assert.deepEqual(event.data, {})
    }
  })

  test('a confirmação na Lixeira identifica o alvo e a exclusão definitiva', async ({
    client,
    assert,
  }) => {
    const message = await makeMessage({ title: 'Gravação <de teste>', deleted: true })
    const page = await client.get('/admin/lixeira').loginAs(await makeAdmin())
    page.assertStatus(200)
    const form = page.text().split(`action="/admin/lixeira/${message.id}/excluir-de-vez"`)[1]
    assert.exists(form)
    const confirmation = form.split('</form>')[0]
    assert.include(confirmation, '<details class="confirmacao-alternativa"')
    assert.include(confirmation, 'Excluir de vez esta mensagem?')
    assert.include(confirmation, 'class="confirmacao-alvo">Gravação &lt;de teste&gt;</p>')
    assert.include(confirmation, 'A exclusão é definitiva.')
    assert.include(confirmation, 'type="submit">Excluir de vez</button>')
  })

  test('excluir de vez remove dependências e jobs antes dos dois objetos', async ({
    client,
    assert,
  }) => {
    const message = await makeMessage({ deleted: true, approved: ['Oficial'], draft: ['Rascunho'] })
    await db.table('engine_transcripts').insert({
      message_id: message.id,
      engine: 'groq-whisper-large-v3',
      payload: '{}',
      created_at: new Date(),
    })
    await PrepareAudio.enqueue(message.id)
    const disk = drive.use()
    await disk.put(message.originalKey, 'original')
    await disk.put(message.convertedKey!, 'convertido')
    const response = await client
      .post(`/admin/lixeira/${message.id}/excluir-de-vez`)
      .loginAs(await makeAdmin())
      .withCsrfToken()
      .redirects(0)
    response.assertStatus(302)
    assert.isNull(await Message.find(message.id))
    for (const table of ['segments', 'versions', 'engine_transcripts']) {
      assert.isEmpty(await db.from(table).where('message_id', message.id))
    }
    assert.isFalse(await disk.exists(message.originalKey))
    assert.isFalse(await disk.exists(message.convertedKey!))
    assert.isEmpty(
      await db.from('queue_jobs').whereRaw("data::jsonb ->> 'name' = ?", ['prepare_audio'])
    )
    const event = await db.from('audit_events').where('action', 'message_purged').firstOrFail()
    assert.deepEqual(event.data, {})
  })

  test('a limpeza durável espera vencer qualquer URL de envio já assinada (C15, C24)', async ({
    assert,
  }) => {
    const message = await makeMessage({ deleted: true })
    const before = Date.now()
    await manageMessage(await makeAdmin(), message.id, 'excluir_de_vez')
    const [job] = await db.from('queue_jobs')
    assert.equal(job.status, 'delayed')
    assert.isAtLeast(Number(job.execute_at), before + 15 * 60 * 1000)
  })

  test('falha parcial do armazenamento mantém a limpeza na fila e nunca uma mensagem sem áudio', async ({
    assert,
  }) => {
    const message = await makeMessage({ deleted: true })
    const admin = await makeAdmin()
    const disk = drive.use()
    await disk.put(message.originalKey, 'original')
    await disk.put(message.convertedKey!, 'convertido')
    const originalDelete = disk.delete.bind(disk)
    const calls: string[] = []
    disk.delete = async (key) => {
      assert.isNull(await Message.find(message.id), 'o COMMIT vem antes de apagar qualquer objeto')
      assert.isEmpty(await db.from('versions').where('message_id', message.id))
      calls.push(key)
      if (key === message.convertedKey) throw new Error('S3 indisponível')
      await originalDelete(key)
    }
    try {
      assert.isFalse(await manageMessage(admin, message.id, 'excluir_de_vez'))
    } finally {
      disk.delete = originalDelete
    }
    assert.deepEqual(calls, [message.originalKey, message.convertedKey])
    assert.isFalse(await disk.exists(message.originalKey))
    assert.isTrue(await disk.exists(message.convertedKey!))
    const jobs = await db.from('queue_jobs')
    const cleanup = jobs
      .map((row) => JSON.parse(row.data))
      .find((row) => row.name === 'delete_message_audio')
    assert.exists(cleanup)
    const job = new DeleteMessageAudio()
    job.$hydrate(cleanup.payload, {} as never)
    await job.execute()
    assert.isFalse(await disk.exists(message.convertedKey!))
  })

  test('falha na auditoria reverte exclusão sem tocar nos objetos', async ({ client, assert }) => {
    const message = await makeMessage({ deleted: true, approved: ['Texto'] })
    await drive.use().put(message.originalKey, 'original')
    await db.rawQuery(
      "ALTER TABLE audit_events ADD CONSTRAINT teste_purge CHECK (action <> 'message_purged')"
    )
    try {
      const response8 = await client
        .post(`/admin/lixeira/${message.id}/excluir-de-vez`)
        .loginAs(await makeAdmin())
        .withCsrfToken()

      response8.assertStatus(500)
    } finally {
      await db.rawQuery('ALTER TABLE audit_events DROP CONSTRAINT teste_purge')
    }
    assert.exists(await Message.find(message.id))
    assert.isTrue(await drive.use().exists(message.originalKey))
    await drive.use().delete(message.originalKey)
  })

  test('leitor não renomeia nem exclui; admin só expurga o que está na lixeira', async ({
    client,
  }) => {
    const message = await makeMessage({ approved: ['Texto'], status: 'aprovada' })
    const reader = await makeUser()
    for (const action of ['renomear', 'excluir']) {
      const response9 = await client
        .post(`/mensagens/${message.id}/${action}`)
        .loginAs(reader)
        .withCsrfToken()

      response9.assertStatus(403)
    }
    const admin = await makeAdmin()
    for (const action of ['restaurar', 'excluir-de-vez']) {
      const response10 = await client
        .post(`/admin/lixeira/${message.id}/${action}`)
        .loginAs(admin)
        .withCsrfToken()

      response10.assertStatus(404)
    }
  })
})
