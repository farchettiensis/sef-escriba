import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import { makeAdmin, makeUser } from '#tests/helpers'

test.group('admin: pessoas', () => {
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
})
