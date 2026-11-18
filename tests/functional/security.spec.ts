import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import type User from '#models/user'
import { makeUser } from '#tests/helpers'

/** `default-src 'self';script-src 'self'` → { 'default-src': "'self'", ... } */
function directives(header: string) {
  return Object.fromEntries(
    header
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [name, ...values] = part.split(/\s+/)
        return [name, values.join(' ')]
      })
  )
}

test.group('cabeçalhos de segurança (C7)', () => {
  test('CSP e Referrer-Policy numa página aberta', async ({ client, assert }) => {
    const response = await client.get('/entrar')

    response.assertStatus(200)
    assert.deepEqual(directives(response.header('content-security-policy') ?? ''), {
      'default-src': "'self'",
      'script-src': "'self'",
      'style-src': "'self'",
      'img-src': "'self' https://*.googleusercontent.com",
      'media-src': "'self'",
      'connect-src': "'self'",
      'object-src': "'none'",
      'base-uri': "'none'",
      'frame-ancestors': "'none'",
      'form-action': "'self'",
    })
    response.assertHeader('referrer-policy', 'same-origin')
    response.assertHeader('x-frame-options', 'DENY')
    response.assertHeader('x-content-type-options', 'nosniff')
  })

  test('CSP numa página logada', async ({ client, assert }) => {
    const user = await makeUser({ googleId: 'g-pessoa' })
    const response = await client.get('/perfil').loginAs(user)

    response.assertStatus(200)
    assert.include(response.header('content-security-policy'), "script-src 'self'")
    response.assertHeader('referrer-policy', 'same-origin')
  })

  test('Referrer-Policy também na página de rota que não existe', async ({ client }) => {
    const response = await client.get('/nao-existe')

    response.assertStatus(404)
    response.assertHeader('referrer-policy', 'same-origin')
  })
})

test.group('CSRF por fetch (C6)', () => {
  async function page(client: ApiClient, user: User) {
    const response = await client.get('/perfil').loginAs(user)
    const token = /<meta name="csrf-token" content="([^"]+)">/.exec(response.text())?.[1]
    return { session: response.session(), token }
  }

  test('o layout traz o token numa <meta>', async ({ client, assert }) => {
    const user = await makeUser({ googleId: 'g-pessoa' })
    const { token } = await page(client, user)
    assert.isString(token)
    assert.isAbove(token!.length, 10)
  })

  test('fetch sem X-CSRF-TOKEN recebe 403 e não muda nada', async ({ client, assert }) => {
    const user = await makeUser({ googleId: 'g-pessoa', name: 'Maria' })
    const { session } = await page(client, user)

    const response = await client
      .post('/perfil')
      .json({ name: 'Outra' })
      .header('accept', 'application/json')
      .loginAs(user)
      .withSession(session)
      .redirects(0)

    response.assertStatus(403)
    await user.refresh()
    assert.equal(user.name, 'Maria')
  })

  test('corpo JSON sem token recebe 403 mesmo com Accept */*', async ({ client, assert }) => {
    const user = await makeUser({ googleId: 'g-pessoa', name: 'Maria' })
    const { session } = await page(client, user)

    const response = await client
      .post('/perfil')
      .json({ name: 'Outra' })
      .header('accept', '*/*')
      .loginAs(user)
      .withSession(session)
      .redirects(0)

    response.assertStatus(403)
    await user.refresh()
    assert.equal(user.name, 'Maria')
  })

  test('fetch com o X-CSRF-TOKEN da <meta> passa', async ({ client, assert }) => {
    const user = await makeUser({ googleId: 'g-pessoa', name: 'Maria' })
    const { session, token } = await page(client, user)

    const response = await client
      .post('/perfil')
      .json({ name: 'Outra' })
      .header('accept', 'application/json')
      .header('x-csrf-token', token!)
      .loginAs(user)
      .withSession(session)
      .redirects(0)

    response.assertStatus(302)
    await user.refresh()
    assert.equal(user.name, 'Outra')
  })

  test('formulário sem token continua voltando para a página, sem 403', async ({ client }) => {
    const user = await makeUser({ googleId: 'g-pessoa' })

    const response = await client
      .post('/perfil')
      .form({ name: 'Outra' })
      .header('referer', '/perfil')
      .loginAs(user)
      .redirects(0)

    response.assertStatus(302)
  })
})
