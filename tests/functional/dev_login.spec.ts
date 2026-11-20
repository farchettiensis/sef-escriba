import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import User from '#models/user'
import { makeAdmin, makeUser } from '#tests/helpers'

/* ADR 0011: entrar sem Google, só fora da produção e com DEV_LOGIN=true (.env.test). */

test.group('entrada de desenvolvimento', () => {
  test('lista as pessoas ativas, com o papel, e não as desativadas', async ({ client, assert }) => {
    await makeAdmin('admin@example.com')
    await makeUser({ email: 'leitora@example.com', role: 'leitor', name: 'Leitora' })
    await makeUser({ email: 'saiu@example.com', role: 'revisor', disabledAt: DateTime.now() })

    const response = await client.get('/dev/entrar')
    response.assertStatus(200)
    const html = response.text()
    assert.include(html, 'admin@example.com')
    assert.include(html, 'leitora@example.com')
    assert.include(html, 'leitor')
    assert.notInclude(html, 'saiu@example.com')
    assert.include(html, 'Só em desenvolvimento')
  })

  test('entra como a pessoa escolhida e grava auditoria', async ({ client, assert }) => {
    const leitora = await makeUser({
      email: 'leitora@example.com',
      role: 'leitor',
      name: 'Leitora',
    })

    const response = await client.post(`/dev/entrar/${leitora.id}`).withCsrfToken().redirects(0)
    response.assertStatus(302)
    response.assertHeader('location', '/')

    /* A sessão guarda o id da pessoa, como no login com Google. */
    assert.equal(response.session()['auth_web'], leitora.id)

    const events = await db.from('audit_events').where('action', 'dev_sign_in')
    assert.lengthOf(events, 1)
    assert.equal(events[0].actor_id, leitora.id)
  })

  test('pessoa desativada ou inexistente não entra', async ({ client, assert }) => {
    const gone = await makeUser({ email: 'saiu@example.com', disabledAt: DateTime.now() })
    for (const id of [gone.id, '00000000-0000-4000-8000-000000000000']) {
      const response = await client.post(`/dev/entrar/${id}`).withCsrfToken().redirects(0)
      response.assertStatus(404)
    }
    assert.lengthOf(await db.from('audit_events').where('action', 'dev_sign_in'), 0)
  })

  test('sem o token CSRF, não entra', async ({ client, assert }) => {
    const leitora = await makeUser({ email: 'leitora@example.com', role: 'leitor' })
    const response = await client.post(`/dev/entrar/${leitora.id}`).redirects(0)
    /* O Shield devolve para a página de onde veio (sem Referer, `/`), sem abrir sessão. */
    assert.isUndefined(response.session()['auth_web'])
    assert.lengthOf(await db.from('audit_events').where('action', 'dev_sign_in'), 0)
  })

  test('cria pessoa de teste revisor ou leitor, com o e-mail normalizado', async ({
    client,
    assert,
  }) => {
    const response = await client
      .post('/dev/entrar')
      .form({ email: '  Teste.Leitor@Example.com ', papel: 'leitor' })
      .withCsrfToken()
      .redirects(0)
    response.assertStatus(302)
    response.assertHeader('location', '/dev/entrar')

    const user = await User.findByOrFail('email', 'teste.leitor@example.com')
    assert.equal(user.role, 'leitor')
    assert.isNull(user.googleId)
    const events = await db.from('audit_events').where('action', 'dev_user_created')
    assert.lengthOf(events, 1)
    assert.equal(events[0].subject_id, user.id)
  })

  test('não cria admin, nem e-mail repetido ou inválido (C4)', async ({ client, assert }) => {
    await makeUser({ email: 'ja@example.com', role: 'revisor' })
    for (const form of [
      { email: 'novo@example.com', papel: 'admin' },
      { email: 'ja@example.com', papel: 'leitor' },
      { email: 'não é e-mail', papel: 'leitor' },
    ]) {
      await client.post('/dev/entrar').form(form).withCsrfToken().redirects(0)
    }
    assert.isNull(await User.findBy('email', 'novo@example.com'))
    assert.lengthOf(await User.query().where('role', 'admin'), 0)
    assert.lengthOf(await User.all(), 1)
  })

  test('/entrar mostra o atalho só quando a entrada de desenvolvimento existe', async ({
    client,
  }) => {
    const response = await client.get('/entrar')
    response.assertTextIncludes('href="/dev/entrar"')
  })
})
