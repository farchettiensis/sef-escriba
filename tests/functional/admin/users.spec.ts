import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import { makeAdmin, makeUser, makeMessage } from '#tests/helpers'

import { openReview, saveDraft } from '#services/drafts'
import { removeUserData } from '#services/user_data_removal'
import Segment from '#models/segment'

test.group('admin: pessoas', () => {
  for (const after of ['desativar', 'reativar', 'remover'] as const) {
    test(`desativar libera todas as revisões e preserva o rascunho: ${after}`, async ({
      client,
      assert,
    }) => {
      const admin = await makeAdmin()
      const a = await makeUser({ email: 'a@example.com', role: 'revisor' })
      const b = await makeUser({ email: 'b@example.com', role: 'revisor' })
      const first = await makeMessage({ draft: ['Original'] })
      const second = await makeMessage({ draft: ['Outra'] })
      const other = await makeMessage({ draft: ['De B'] })
      await openReview(a, first.id)
      await openReview(a, second.id)
      await openReview(b, other.id)
      await saveDraft(a, first.id, 0, [{ posicao: 0, texto: 'Rascunho de A' }])
      const response = await client
        .post(`/admin/usuarios/${a.id}/desativar`)
        .loginAs(admin)
        .withCsrfToken()
        .redirects(0)
      response.assertStatus(302)
      for (const message of [first, second]) {
        await message.refresh()
        assert.isNull(message.editingBy)
        assert.isNull(message.editingSince)
        assert.equal(message.status, 'em_revisao')
      }
      const events = await db.from('audit_events').where('action', 'message_review_released')
      assert.lengthOf(events, 2)
      assert.sameMembers(
        events.map((event) => event.subject_id),
        [first.id, second.id]
      )
      for (const event of events) {
        assert.equal(event.actor_id, admin.id)
        assert.equal(event.subject_type, 'message')
        assert.deepEqual(event.data, { from: a.id })
      }
      await other.refresh()
      assert.equal(other.editingBy, b.id)
      if (after === 'reativar') {
        await client
          .post(`/admin/usuarios/${a.id}/reativar`)
          .loginAs(admin)
          .withCsrfToken()
          .redirects(0)
      } else if (after === 'remover') {
        await removeUserData(a.id, admin)
      }
      const opening = await openReview(b, first.id)
      assert.equal(opening.holder?.id, b.id)
      assert.equal(opening.message.draftRevision, 1)
      const segment = await Segment.query().where('message_id', first.id).firstOrFail()
      assert.equal(segment.text, 'Rascunho de A')
      assert.notExists(
        await db.from('audit_events').where('action', 'message_review_taken').first()
      )
    })
  }

  test('falha na auditoria da liberação desfaz também a desativação', async ({
    client,
    assert,
  }) => {
    const admin = await makeAdmin()
    const a = await makeUser({ role: 'revisor' })
    const message = await makeMessage({ draft: ['Original'] })
    await openReview(a, message.id)
    await db.rawQuery(
      `ALTER TABLE audit_events ADD CONSTRAINT teste_sem_liberacao CHECK (action <> 'message_review_released')`
    )
    try {
      const response = await client
        .post(`/admin/usuarios/${a.id}/desativar`)
        .loginAs(admin)
        .withCsrfToken()
      response.assertStatus(500)
    } finally {
      await db.rawQuery('ALTER TABLE audit_events DROP CONSTRAINT teste_sem_liberacao')
    }
    await a.refresh()
    await message.refresh()
    assert.isNull(a.disabledAt)
    assert.equal(message.editingBy, a.id)
    assert.isNotNull(message.editingSince)
    assert.notExists(await db.from('audit_events').where('action', 'user_disabled').first())
  })

  test('lista as pessoas com papel e situação', async ({ client }) => {
    const admin = await makeAdmin()
    await makeUser({ email: 'maria@gmail.com', googleId: 'g-maria', name: 'Maria Silva' })

    const page = await client.get('/admin/usuarios').loginAs(admin)

    page.assertStatus(200)
    page.assertTextIncludes('Maria Silva')
    page.assertTextIncludes('maria@gmail.com')
  })

  test('POST /admin/usuarios/:id/papel muda leitor para revisor e audita', async ({
    client,
    assert,
  }) => {
    const admin = await makeAdmin()
    const user = await makeUser({ email: 'maria@gmail.com', googleId: 'g-maria' })

    const response = await client
      .post(`/admin/usuarios/${user.id}/papel`)
      .form({ role: 'revisor' })
      .loginAs(admin)
      .withCsrfToken()
      .redirects(0)

    response.assertHeader('location', '/admin/usuarios')
    await user.refresh()
    assert.equal(user.role, 'revisor')
    const event = await db.from('audit_events').where('action', 'role_changed').firstOrFail()
    assert.equal(event.actor_id, admin.id)
    assert.deepEqual(event.data, { from: 'leitor', to: 'revisor' })
  })

  test('POST /admin/usuarios/:id/papel com role=admin → 422 e papel inalterado', async ({
    client,
    assert,
  }) => {
    const admin = await makeAdmin()
    const user = await makeUser({ email: 'maria@gmail.com', googleId: 'g-maria' })

    const response = await client
      .post(`/admin/usuarios/${user.id}/papel`)
      .form({ role: 'admin' })
      .loginAs(admin)
      .withCsrfToken()
      .redirects(0)

    response.assertStatus(422)
    await user.refresh()
    assert.equal(user.role, 'leitor')
    assert.notExists(await db.from('audit_events').where('action', 'role_changed').first())
  })

  test('admin não muda o papel de outro admin → 403', async ({ client, assert }) => {
    const admin = await makeAdmin()
    const other = await makeAdmin('outra@example.com')

    const response = await client
      .post(`/admin/usuarios/${other.id}/papel`)
      .form({ role: 'leitor' })
      .loginAs(admin)
      .withCsrfToken()

    response.assertStatus(403)
    await other.refresh()
    assert.equal(other.role, 'admin')
  })

  test('admin não consegue desativar outro admin → 403', async ({ client, assert }) => {
    const admin = await makeAdmin()
    const other = await makeAdmin('outra@example.com')

    const response = await client
      .post(`/admin/usuarios/${other.id}/desativar`)
      .loginAs(admin)
      .withCsrfToken()

    response.assertStatus(403)
    await other.refresh()
    assert.isNull(other.disabledAt)
  })

  test('admin não desativa a si mesmo → 403', async ({ client, assert }) => {
    const admin = await makeAdmin()
    const response = await client
      .post(`/admin/usuarios/${admin.id}/desativar`)
      .loginAs(admin)
      .withCsrfToken()
    response.assertStatus(403)
    await admin.refresh()
    assert.isNull(admin.disabledAt)
  })

  test('desativar usuário grava disabled_at e audita user_disabled', async ({ client, assert }) => {
    const admin = await makeAdmin()
    const user = await makeUser({ email: 'maria@gmail.com', googleId: 'g-maria' })

    const response = await client
      .post(`/admin/usuarios/${user.id}/desativar`)
      .loginAs(admin)
      .withCsrfToken()
      .redirects(0)

    response.assertHeader('location', '/admin/usuarios')
    await user.refresh()
    assert.isNotNull(user.disabledAt)
    const event = await db.from('audit_events').where('action', 'user_disabled').firstOrFail()
    assert.equal(event.subject_id, user.id)
    assert.equal(event.actor_id, admin.id)
  })

  test('reativar usuário limpa disabled_at e audita user_enabled', async ({ client, assert }) => {
    const admin = await makeAdmin()
    const user = await makeUser({
      email: 'maria@gmail.com',
      googleId: 'g-maria',
      disabledAt: DateTime.now(),
    })

    await client
      .post(`/admin/usuarios/${user.id}/reativar`)
      .loginAs(admin)
      .withCsrfToken()
      .redirects(0)

    await user.refresh()
    assert.isNull(user.disabledAt)
    assert.exists(await db.from('audit_events').where('action', 'user_enabled').first())
  })

  test('usuário inexistente → 404', async ({ client }) => {
    const admin = await makeAdmin()
    const response = await client
      .post('/admin/usuarios/00000000-0000-0000-0000-000000000000/desativar')
      .loginAs(admin)
      .withCsrfToken()
    response.assertStatus(404)
  })

  test('revisor em /admin/usuarios → 403', async ({ client }) => {
    const revisor = await makeUser({ email: 'rev@gmail.com', googleId: 'g-rev', role: 'revisor' })
    const response = await client.get('/admin/usuarios').loginAs(revisor)
    response.assertStatus(403)
  })

  test('POST /admin/usuarios/:id/remover-dados remove os dados de quem está desativado', async ({
    client,
    assert,
  }) => {
    const admin = await makeAdmin()
    const user = await makeUser({
      email: 'maria@gmail.com',
      googleId: 'g-maria',
      name: 'Maria Silva',
      disabledAt: DateTime.now(),
    })

    const response = await client
      .post(`/admin/usuarios/${user.id}/remover-dados`)
      .loginAs(admin)
      .withCsrfToken()
      .redirects(0)

    response.assertHeader('location', '/admin/usuarios')
    await user.refresh()
    assert.equal(user.name, 'pessoa removida')
    assert.isNull(user.googleId)
    assert.exists(await db.from('audit_events').where('action', 'user.data_removed').first())

    const page = await client
      .get('/admin/usuarios')
      .loginAs(admin)
      .withSession(response.session())
      .withFlashMessages(response.flashMessages())
    page.assertTextIncludes('Os dados de Maria Silva foram removidos.')
    page.assertTextIncludes('pessoa removida')
    page.assertTextIncludes('Dados removidos em')
    page.assertTextIncludes('Nada a fazer')
    assert.notInclude(page.text(), user.email)
  })

  test('remover dados de quem tem acesso → 409 e nada muda', async ({ client, assert }) => {
    const admin = await makeAdmin()
    const user = await makeUser({ email: 'maria@gmail.com', googleId: 'g-maria' })

    const response = await client
      .post(`/admin/usuarios/${user.id}/remover-dados`)
      .loginAs(admin)
      .withCsrfToken()

    response.assertStatus(409)
    await user.refresh()
    assert.equal(user.email, 'maria@gmail.com')
    assert.equal(user.googleId, 'g-maria')
  })

  test('admin não remove os dados de outro admin nem os seus → 403', async ({ client, assert }) => {
    const admin = await makeAdmin()
    const other = await makeAdmin('outra@example.com')
    other.disabledAt = DateTime.now()
    await other.save()

    for (const target of [other, admin]) {
      const response = await client
        .post(`/admin/usuarios/${target.id}/remover-dados`)
        .loginAs(admin)
        .withCsrfToken()
      response.assertStatus(403)
    }
    await other.refresh()
    assert.equal(other.email, 'outra@example.com')
    assert.notExists(await db.from('audit_events').where('action', 'user.data_removed').first())
  })

  test('revisor e leitor não removem dados → 403', async ({ client, assert }) => {
    const target = await makeUser({
      email: 'maria@gmail.com',
      googleId: 'g-maria',
      disabledAt: DateTime.now(),
    })
    for (const role of ['revisor', 'leitor'] as const) {
      const actor = await makeUser({ email: `${role}@gmail.com`, googleId: `g-${role}`, role })
      const response = await client
        .post(`/admin/usuarios/${target.id}/remover-dados`)
        .loginAs(actor)
        .withCsrfToken()
      response.assertStatus(403)
    }
    await target.refresh()
    assert.equal(target.email, 'maria@gmail.com')
  })

  test('"Remover dados" só aparece para quem está desativado', async ({ client, assert }) => {
    const admin = await makeAdmin()
    const active = await makeUser({ email: 'ativa@gmail.com', googleId: 'g-ativa' })
    const disabled = await makeUser({
      email: 'maria@gmail.com',
      googleId: 'g-maria',
      name: 'Maria Silva',
      disabledAt: DateTime.now(),
    })

    const page = await client.get('/admin/usuarios').loginAs(admin)

    assert.include(page.text(), `/admin/usuarios/${disabled.id}/remover-dados`)
    assert.notInclude(page.text(), `/admin/usuarios/${active.id}/remover-dados`)
    page.assertTextIncludes('Remover os dados desta pessoa?')
    page.assertTextIncludes('class="confirmacao-alvo">Maria Silva</p>')
  })

  test('depois da remoção, não se reativa nem muda o papel → 409', async ({ client, assert }) => {
    const admin = await makeAdmin()
    const user = await makeUser({
      email: 'maria@gmail.com',
      googleId: 'g-maria',
      disabledAt: DateTime.now(),
    })
    await client
      .post(`/admin/usuarios/${user.id}/remover-dados`)
      .loginAs(admin)
      .withCsrfToken()
      .redirects(0)

    const enable = await client
      .post(`/admin/usuarios/${user.id}/reativar`)
      .loginAs(admin)
      .withCsrfToken()
    enable.assertStatus(409)
    const role = await client
      .post(`/admin/usuarios/${user.id}/papel`)
      .form({ role: 'revisor' })
      .loginAs(admin)
      .withCsrfToken()
    role.assertStatus(409)

    await user.refresh()
    assert.isNotNull(user.disabledAt)
    assert.equal(user.role, 'leitor')
  })

  test('em Convites, o convite de quem foi removido aparece sem o e-mail', async ({
    client,
    assert,
  }) => {
    const admin = await makeAdmin()
    const user = await makeUser({ email: 'maria@gmail.com', googleId: 'g-maria' })
    await db.table('invitations').insert({
      email: 'maria@gmail.com',
      role: 'leitor',
      token_hash: 'hash-aceito',
      invited_by: admin.id,
      accepted_by: user.id,
      accepted_at: new Date(),
      expires_at: new Date(),
      created_at: new Date(),
    })
    user.disabledAt = DateTime.now()
    await user.save()
    await client
      .post(`/admin/usuarios/${user.id}/remover-dados`)
      .loginAs(admin)
      .withCsrfToken()
      .redirects(0)

    const page = await client.get('/admin/convites').loginAs(admin)

    page.assertStatus(200)
    page.assertTextIncludes('pessoa removida')
    assert.notInclude(page.text(), 'maria@gmail.com')
    assert.notInclude(page.text(), user.id)
  })
})
