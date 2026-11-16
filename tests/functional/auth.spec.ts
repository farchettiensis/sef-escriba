import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import { createInvitation } from '#services/invitation_service'
import { fakeGoogle } from '#tests/google_fake'
import { makeAdmin, makeUser } from '#tests/helpers'

test.group('autenticação', (group) => {
  let restoreGoogle: (() => void) | undefined
  group.each.teardown(() => {
    restoreGoogle?.()
    restoreGoogle = undefined
  })

  test('rota autenticada sem sessão redireciona para /entrar', async ({ client }) => {
    const response = await client.get('/').redirects(0)
    response.assertStatus(302)
    response.assertHeader('location', '/entrar')
  })

  test('GET /auth/google/redirect manda para o Google', async ({ client, assert }) => {
    restoreGoogle = fakeGoogle()
    const response = await client.get('/auth/google/redirect').redirects(0)
    response.assertStatus(302)
    assert.match(response.header('location') ?? '', /^https:\/\/accounts\.google\.com\//)
  })

  test('callback com resultado not_invited redireciona para /entrar?erro=not_invited sem sessão', async ({
    client,
  }) => {
    restoreGoogle = fakeGoogle({ email: 'estranho@gmail.com', id: 'google-estranho' })

    const response = await client.get('/auth/google/callback').redirects(0)
    response.assertStatus(302)
    response.assertHeader('location', '/entrar?erro=not_invited')

    const home = await client
      .get('/')
      .withCookie('escriba-sessao', response.cookie('escriba-sessao')?.value ?? '')
      .redirects(0)
    home.assertHeader('location', '/entrar')
  })

  test('callback com a query do Google não a repassa no redirecionamento de erro', async ({
    client,
  }) => {
    restoreGoogle = fakeGoogle({ email: 'estranho@gmail.com', id: 'google-estranho' })
    const response = await client
      .get('/auth/google/callback?state=abc&code=4%2F0Aabc&scope=email')
      .redirects(0)
    response.assertHeader('location', '/entrar?erro=not_invited')
  })

  test('callback com convite e a query do Google vai para /perfil?bem-vindo=1 sem a query', async ({
    client,
  }) => {
    const admin = await makeAdmin()
    const { link } = await createInvitation({
      email: 'maria@gmail.com',
      role: 'leitor',
      invitedBy: admin,
    })
    restoreGoogle = fakeGoogle()
    const response = await client
      .get('/auth/google/callback?state=abc&code=xyz')
      .withSession({ inviteToken: link.split('/convite/')[1] })
      .redirects(0)
    response.assertHeader('location', '/perfil?bem-vindo=1')
  })

  test('callback cancelado no Google volta para /entrar?erro=google', async ({ client }) => {
    restoreGoogle = fakeGoogle({ ok: false, reason: 'cancelled' })
    const response = await client.get('/auth/google/callback').redirects(0)
    response.assertHeader('location', '/entrar?erro=google')
  })

  test('callback com convite válido cria sessão e redireciona para o perfil', async ({
    client,
    assert,
  }) => {
    const admin = await makeAdmin()
    const { link } = await createInvitation({
      email: 'maria@gmail.com',
      role: 'leitor',
      invitedBy: admin,
    })
    const token = link.split('/convite/')[1]
    restoreGoogle = fakeGoogle()

    const response = await client
      .get('/auth/google/callback')
      .withSession({ inviteToken: token })
      .redirects(0)

    response.assertStatus(302)
    response.assertHeader('location', '/perfil?bem-vindo=1')
    const user = await db.from('users').where('email', 'maria@gmail.com').firstOrFail()
    assert.equal(user.role, 'leitor')
    assert.notProperty(response.session(), 'inviteToken')
    assert.equal(response.session()['auth_web'], user.id)
  })

  test('callback sem convite de usuário existente vai para /', async ({ client }) => {
    await makeUser({ email: 'maria@gmail.com', googleId: 'google-maria' })
    restoreGoogle = fakeGoogle()
    const response = await client.get('/auth/google/callback').redirects(0)
    response.assertHeader('location', '/')
  })

  test('usuário desativado com sessão aberta é deslogado na próxima requisição', async ({
    client,
    assert,
  }) => {
    const user = await makeUser({
      email: 'maria@gmail.com',
      googleId: 'google-maria',
      disabledAt: DateTime.now(),
    })

    const response = await client.get('/').loginAs(user).redirects(0)

    response.assertStatus(302)
    response.assertHeader('location', '/entrar?erro=disabled')
    assert.notProperty(response.session(), 'auth_web')
  })

  test('usuário ativo logado vê a página inicial', async ({ client }) => {
    const user = await makeUser({ email: 'maria@gmail.com', googleId: 'google-maria' })
    const response = await client.get('/').loginAs(user)
    response.assertStatus(200)
  })

  test('leitor em rota com role(["admin"]) recebe 403', async ({ client }) => {
    const user = await makeUser({ email: 'leo@gmail.com', googleId: 'g-leo', role: 'leitor' })
    const response = await client.get('/admin').loginAs(user).redirects(0)
    response.assertStatus(403)
  })

  test('admin passa pela rota com role(["admin"])', async ({ client }) => {
    const admin = await makeAdmin()
    const response = await client.get('/admin').loginAs(admin).redirects(0)
    response.assertStatus(302)
    response.assertHeader('location', '/admin/convites')
  })

  test('POST /sair encerra a sessão', async ({ client, assert }) => {
    const user = await makeUser({ email: 'maria@gmail.com', googleId: 'google-maria' })

    const response = await client.post('/sair').loginAs(user).withCsrfToken().redirects(0)

    response.assertStatus(302)
    response.assertHeader('location', '/entrar')
    assert.notProperty(response.session(), 'auth_web')
  })

  test('POST /sair sem token CSRF não encerra a sessão', async ({ client, assert }) => {
    const user = await makeUser({ email: 'maria@gmail.com', googleId: 'google-maria' })
    const response = await client.post('/sair').loginAs(user).redirects(0)
    assert.notEqual(response.header('location'), '/entrar')
    assert.equal(response.session()['auth_web'], user.id)
  })

  test('callback acima de 20 por minuto do mesmo IP recebe 429', async ({ client }) => {
    restoreGoogle = fakeGoogle({ email: 'estranho@gmail.com', id: 'google-estranho' })
    for (let i = 0; i < 20; i++) {
      const ok = await client.get('/auth/google/callback').redirects(0)
      ok.assertStatus(302)
    }
    const blocked = await client.get('/auth/google/callback').redirects(0)
    blocked.assertStatus(429)
  })
})
