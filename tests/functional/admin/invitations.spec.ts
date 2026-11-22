import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import { createInvitation, findInvitationByToken } from '#services/invitation_service'
import { makeAdmin, makeUser } from '#tests/helpers'

async function count(table: string) {
  const row = await db.from(table).count('* as n').firstOrFail()
  return Number(row.n)
}

test.group('admin: convites', () => {
  test('admin cria convite e vê o link uma vez', async ({ client, assert }) => {
    const admin = await makeAdmin()

    const created = await client
      .post('/admin/convites')
      .form({ email: 'Maria@Gmail.com', role: 'revisor' })
      .loginAs(admin)
      .withCsrfToken()
      .redirects(0)
    created.assertStatus(302)
    created.assertHeader('location', '/admin/convites')

    const row = await db.from('invitations').firstOrFail()
    assert.equal(row.email, 'maria@gmail.com')
    assert.equal(row.role, 'revisor')
    assert.exists(await db.from('audit_events').where('action', 'invitation_created').first())

    const page = await client
      .get('/admin/convites')
      .loginAs(admin)
      .withSession(created.session())
      .withFlashMessages(created.flashMessages())
    page.assertStatus(200)
    const link = /\/convite\/([A-Za-z0-9_-]{43})/.exec(page.text())
    assert.isNotNull(link)
    const found = await findInvitationByToken(link![1])
    assert.equal(found?.invitation.id, row.id)
    page.assertTextIncludes('Copiar link')

    const again = await client.get('/admin/convites').loginAs(admin)
    assert.notMatch(again.text(), /\/convite\/[A-Za-z0-9_-]{43}/)
    again.assertTextIncludes('maria@gmail.com')
  })

  test('POST /admin/convites com role=admin → 422 e nada gravado', async ({ client, assert }) => {
    const admin = await makeAdmin()

    const response = await client
      .post('/admin/convites')
      .form({ email: 'maria@gmail.com', role: 'admin' })
      .loginAs(admin)
      .withCsrfToken()
      .redirects(0)

    response.assertStatus(422)
    assert.equal(await count('invitations'), 0)
  })

  test('POST /admin/convites com e-mail inválido → 422 com mensagem', async ({ client }) => {
    const admin = await makeAdmin()
    const response = await client
      .post('/admin/convites')
      .form({ email: 'nao-e-email', role: 'leitor' })
      .loginAs(admin)
      .withCsrfToken()
    response.assertStatus(422)
    response.assertTextIncludes('Digite um e-mail válido.')
  })

  test('convite para quem já usa o Escriba → 422 com orientação', async ({ client, assert }) => {
    const admin = await makeAdmin()
    await makeUser({ email: 'joao@gmail.com', googleId: 'g-joao' })

    const response = await client
      .post('/admin/convites')
      .form({ email: 'joao@gmail.com', role: 'leitor' })
      .loginAs(admin)
      .withCsrfToken()

    response.assertStatus(422)
    response.assertTextIncludes('joao@gmail.com já usa o Escriba.')
    assert.equal(await count('invitations'), 0)
  })

  test('convite para pessoa desativada → 422 pedindo para reativar', async ({ client, assert }) => {
    const admin = await makeAdmin()
    await makeUser({ email: 'joao@gmail.com', disabledAt: DateTime.now() })

    const response = await client
      .post('/admin/convites')
      .form({ email: 'joao@gmail.com', role: 'leitor' })
      .loginAs(admin)
      .withCsrfToken()
    response.assertStatus(422)
    response.assertTextIncludes('joao@gmail.com está desativada.')
    assert.equal(await count('invitations'), 0)
  })

  test('revisor em /admin/convites → 403', async ({ client }) => {
    const revisor = await makeUser({ email: 'rev@gmail.com', googleId: 'g-rev', role: 'revisor' })
    const response = await client.get('/admin/convites').loginAs(revisor)
    response.assertStatus(403)
  })

  for (const action of ['revogar', 'reemitir']) {
    for (const id of ['nao-e-uuid', 'zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz']) {
      test(`${action} com id ${id} → 404`, async ({ client, assert }) => {
        const admin = await makeAdmin()
        const response = await client
          .post(`/admin/convites/${id}/${action}`)
          .loginAs(admin)
          .withCsrfToken()
          .redirects(0)
        response.assertStatus(404)
        assert.equal(await count('invitations'), 0)
      })
    }
  }

  test('revisor não consegue criar convite → 403', async ({ client, assert }) => {
    const revisor = await makeUser({ email: 'rev@gmail.com', googleId: 'g-rev', role: 'revisor' })
    const response = await client
      .post('/admin/convites')
      .form({ email: 'x@gmail.com', role: 'leitor' })
      .loginAs(revisor)
      .withCsrfToken()
    response.assertStatus(403)
    assert.equal(await count('invitations'), 0)
  })

  test('21º convite na mesma hora → 429', async ({ client, assert }) => {
    const admin = await makeAdmin()
    for (let i = 1; i <= 20; i++) {
      const ok = await client
        .post('/admin/convites')
        .form({ email: `p${i}@gmail.com`, role: 'leitor' })
        .loginAs(admin)
        .withCsrfToken()
        .redirects(0)
      ok.assertStatus(302)
    }

    const blocked = await client
      .post('/admin/convites')
      .form({ email: 'p21@gmail.com', role: 'leitor' })
      .loginAs(admin)
      .withCsrfToken()
      .redirects(0)

    blocked.assertStatus(429)
    assert.equal(await count('invitations'), 20)
  })

  test('revogar e reemitir pelo painel', async ({ client, assert }) => {
    const admin = await makeAdmin()
    const { invitation, link } = await createInvitation({
      email: 'maria@gmail.com',
      role: 'leitor',
      invitedBy: admin,
    })

    const reissued = await client
      .post(`/admin/convites/${invitation.id}/reemitir`)
      .loginAs(admin)
      .withCsrfToken()
      .redirects(0)
    reissued.assertHeader('location', '/admin/convites')
    const old = await findInvitationByToken(link.split('/convite/')[1])
    assert.equal(old?.state, 'revoked')
    assert.equal(await count('invitations'), 2)

    const fresh = await db.from('invitations').whereNull('revoked_at').firstOrFail()
    const revoked = await client
      .post(`/admin/convites/${fresh.id}/revogar`)
      .loginAs(admin)
      .withCsrfToken()
      .redirects(0)
    revoked.assertHeader('location', '/admin/convites')
    const row = await db.from('invitations').where('id', fresh.id).firstOrFail()
    assert.isNotNull(row.revoked_at)
  })

  test('a confirmação para revogar identifica o convite e avisa sobre o link', async ({
    client,
    assert,
  }) => {
    const admin = await makeAdmin()
    const { invitation } = await createInvitation({
      email: 'maria@gmail.com',
      role: 'leitor',
      invitedBy: admin,
    })
    const page = await client.get('/admin/convites').loginAs(admin)
    page.assertStatus(200)
    const form = page.text().split(`action="/admin/convites/${invitation.id}/revogar"`)[1]
    assert.exists(form)
    const confirmation = form.split('</form>')[0]
    assert.include(confirmation, '<details class="confirmacao-alternativa"')
    assert.include(confirmation, 'Revogar este convite?')
    assert.include(confirmation, 'class="confirmacao-alvo">maria@gmail.com</p>')
    assert.include(confirmation, 'O link deixa de funcionar.')
    assert.include(confirmation, 'type="submit">Revogar convite</button>')
  })

  test('lista mostra os estados dos convites', async ({ client }) => {
    const admin = await makeAdmin()
    const { invitation } = await createInvitation({
      email: 'maria@gmail.com',
      role: 'leitor',
      invitedBy: admin,
    })
    await db.from('invitations').where('id', invitation.id).update({ revoked_at: new Date() })
    await createInvitation({ email: 'ana@gmail.com', role: 'revisor', invitedBy: admin })

    const page = await client.get('/admin/convites').loginAs(admin)
    page.assertTextIncludes('Revogado em')
    page.assertTextIncludes('Pendente, vale até')
  })
})
