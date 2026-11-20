import { DateTime } from 'luxon'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { createInvitation, findInvitationByToken } from '#services/invitation_service'
import { makeAdmin, makeUser } from '#tests/helpers'

const MESSAGES: Record<string, string> = {
  not_invited: 'Seu acesso ainda não foi liberado. Peça um convite a um administrador.',
  disabled: 'Seu acesso foi desativado. Fale com um administrador.',
  email_not_verified: 'Sua conta Google não tem o e-mail verificado.',
  invitation_invalid: 'Este convite não é mais válido. Peça um novo convite.',
  invitation_email_mismatch:
    'Este convite foi enviado para outro e-mail. Entre com a conta Google desse e-mail.',
}

async function anInvitation(email = 'maria@gmail.com') {
  const admin = await makeAdmin()
  const { link, invitation } = await createInvitation({ email, role: 'revisor', invitedBy: admin })
  return { token: link.split('/convite/')[1], invitation }
}

test.group('/entrar', () => {
  for (const [reason, message] of Object.entries(MESSAGES)) {
    test(`/entrar?erro=${reason} mostra a mensagem correspondente`, async ({ client }) => {
      const response = await client.get(`/entrar?erro=${reason}`)
      response.assertStatus(200)
      response.assertTextIncludes(message)
      response.assertTextIncludes('Entrar com Google')
    })
  }

  test('/entrar sem erro não mostra mensagem de erro', async ({ client, assert }) => {
    const response = await client.get('/entrar')
    response.assertStatus(200)
    for (const message of Object.values(MESSAGES)) assert.notInclude(response.text(), message)
  })

  test('/entrar com erro desconhecido não ecoa o parâmetro', async ({ client, assert }) => {
    const response = await client.get('/entrar?erro=<script>x</script>')
    response.assertStatus(200)
    assert.notInclude(response.text(), '<script>x</script>')
  })

  test('/entrar identifica a SEF de Pato Branco e não mostra trecho de mensagem', async ({
    client,
    assert,
  }) => {
    const response = await client.get('/entrar')
    response.assertStatus(200)
    response.assertTextIncludes('Sociedade Espírita Fraternidade')
    response.assertTextIncludes('Sociedade Espírita Fraternidade · Pato Branco, PR')
    assert.notInclude(response.text(), 'casa-lugar')
    response.assertTextIncludes('src="/img/sef-simbolo.png"')
    assert.notInclude(response.text(), 'folha-texto')
    assert.notInclude(response.text(), 'A autoridade cristã')
  })

  test('/entrar liga à página Sobre e à política de privacidade', async ({ client }) => {
    const response = await client.get('/entrar')
    response.assertTextIncludes('<a href="/sobre">Sobre</a>')
    response.assertTextIncludes('<a href="/privacidade">Privacidade</a>')
  })

  test('páginas trazem o favicon da SEF', async ({ client }) => {
    const response = await client.get('/entrar')
    response.assertTextIncludes('rel="icon" href="/img/favicon-32.png"')
    response.assertTextIncludes('rel="apple-touch-icon" href="/img/apple-touch-icon.png"')
  })

  test('/entrar logado vai para o início', async ({ client }) => {
    const user = await makeUser({ email: 'maria@gmail.com', googleId: 'g-maria' })
    const response = await client.get('/entrar').loginAs(user).redirects(0)
    response.assertHeader('location', '/')
  })
})

test.group('/sobre', () => {
  test('sem sessão descreve o Escriba e liga à entrada e à privacidade (#7)', async ({
    client,
  }) => {
    const response = await client.get('/sobre').redirects(0)
    response.assertStatus(200)
    response.assertTextIncludes('Transcrição e revisão')
    response.assertTextIncludes('O Escriba transcreve as mensagens')
    response.assertTextIncludes('só entram revisores e leitores convidados pela SEF')
    response.assertTextIncludes('<a href="/privacidade">política de privacidade</a>')
    response.assertTextIncludes('href="/entrar">Entrar</a>')
  })
})

test.group('/privacidade', () => {
  test('/privacidade abre sem sessão, com o contato e o botão Entrar', async ({
    client,
    assert,
  }) => {
    const response = await client.get('/privacidade').redirects(0)
    response.assertStatus(200)
    response.assertTextIncludes('Política de privacidade')
    response.assertTextIncludes('privacidade@sefpatobranco.com.br')
    response.assertTextIncludes('href="/entrar"')
    assert.notInclude(response.text(), 'Voltar ao acervo')
  })

  test('/privacidade com sessão mostra Voltar ao acervo no lugar de Entrar', async ({
    client,
    assert,
  }) => {
    const user = await makeUser({ email: 'maria@gmail.com', googleId: 'g-maria' })
    const response = await client.get('/privacidade').loginAs(user)
    response.assertStatus(200)
    response.assertTextIncludes('Voltar ao acervo')
    assert.notInclude(response.text(), 'href="/entrar"')
  })

  test('/privacidade não tem script nem estilo inline', async ({ client, assert }) => {
    const response = await client.get('/privacidade')
    assert.notMatch(response.text(), /<script(?![^>]*\ssrc=)/)
    assert.notInclude(response.text(), '<style')
    assert.notMatch(response.text(), /\sstyle=/)
    response.assertTextIncludes('href="/css/documento.css"')
  })

  test('/entrar tem link para a política de privacidade', async ({ client }) => {
    const response = await client.get('/entrar')
    response.assertTextIncludes('href="/privacidade"')
  })
})

test.group('/convite/:token', () => {
  test('/convite/:token válido mostra o e-mail convidado e o botão Entrar com Google', async ({
    client,
    assert,
  }) => {
    const { token } = await anInvitation()

    const response = await client.get(`/convite/${token}`)

    response.assertStatus(200)
    response.assertTextIncludes('maria@gmail.com')
    response.assertTextIncludes('Entrar com Google')
    assert.equal(response.session().inviteToken, token)
  })

  test('/convite/:token inválido mostra a mensagem de convite inválido', async ({
    client,
    assert,
  }) => {
    const response = await client.get('/convite/nao-existe')

    response.assertStatus(200)
    response.assertTextIncludes(MESSAGES.invitation_invalid)
    assert.notProperty(response.session(), 'inviteToken')
  })

  test('/convite/:token aberto por usuário logado mostra "Você está conectado como" e não altera o convite', async ({
    client,
    assert,
  }) => {
    const { token } = await anInvitation()
    const joao = await makeUser({ email: 'joao@gmail.com', googleId: 'g-joao', name: 'João' })

    const response = await client.get(`/convite/${token}`).loginAs(joao)

    response.assertStatus(200)
    response.assertTextIncludes('Você está conectado como')
    response.assertTextIncludes('joao@gmail.com')
    response.assertTextIncludes('Saia para aceitar este convite.')
    assert.equal(await stateOf(token), 'pending')
    assert.notProperty(response.session(), 'inviteToken')
    assert.equal(response.session()['auth_web'], joao.id)
  })

  test('/convite/:token aberto por usuário desativado encerra a sessão e mostra o convite', async ({
    client,
    assert,
  }) => {
    const { token } = await anInvitation()
    const joao = await makeUser({
      email: 'joao@gmail.com',
      googleId: 'g-joao',
      disabledAt: DateTime.now(),
    })

    const response = await client.get(`/convite/${token}`).loginAs(joao).redirects(0)

    response.assertStatus(200)
    response.assertTextIncludes('maria@gmail.com')
    response.assertTextIncludes('Entrar com Google')
    assert.notInclude(response.text(), 'Você está conectado como')
    assert.notProperty(response.session(), 'auth_web')
    assert.equal(response.session().inviteToken, token)
    assert.equal(await stateOf(token), 'pending')
  })

  test('sair a partir do convite volta para o convite', async ({ client }) => {
    const { token } = await anInvitation()
    const joao = await makeUser({ email: 'joao@gmail.com', googleId: 'g-joao' })

    const response = await client
      .post('/sair')
      .form({ convite: token })
      .loginAs(joao)
      .withCsrfToken()
      .redirects(0)

    response.assertHeader('location', `/convite/${token}`)
  })

  test('sair com convite malformado não vira redirecionamento para fora', async ({ client }) => {
    const joao = await makeUser({ email: 'joao@gmail.com', googleId: 'g-joao' })

    const response = await client
      .post('/sair')
      .form({ convite: '//evil.example.com' })
      .loginAs(joao)
      .withCsrfToken()
      .redirects(0)

    response.assertHeader('location', '/entrar')
  })
})

test.group('/perfil', () => {
  test('POST /perfil salva o nome de exibição', async ({ client, assert }) => {
    const user = await makeUser({ email: 'maria@gmail.com', googleId: 'g-maria', name: 'Maria' })

    const response = await client
      .post('/perfil')
      .form({ name: '  Maria Silva  ' })
      .loginAs(user)
      .withCsrfToken()
      .redirects(0)

    response.assertStatus(302)
    await user.refresh()
    assert.equal(user.name, 'Maria Silva')
  })

  test('POST /perfil com nome vazio dá erro de validação e não muda o nome', async ({
    client,
    assert,
  }) => {
    const user = await makeUser({ email: 'maria@gmail.com', googleId: 'g-maria', name: 'Maria' })

    const response = await client
      .post('/perfil')
      .form({ name: '   ' })
      .loginAs(user)
      .withCsrfToken()
      .redirects(0)

    response.assertStatus(302)
    response.assertFlashMessage('inputErrorsBag')
    await user.refresh()
    assert.equal(user.name, 'Maria')
  })

  test('POST /perfil com nome de 81 caracteres é recusado', async ({ client, assert }) => {
    const user = await makeUser({ email: 'maria@gmail.com', googleId: 'g-maria', name: 'Maria' })

    await client
      .post('/perfil')
      .form({ name: 'a'.repeat(81) })
      .loginAs(user)
      .withCsrfToken()
      .redirects(0)

    await user.refresh()
    assert.equal(user.name, 'Maria')
  })

  test('GET /perfil?bem-vindo=1 mostra as boas-vindas e o formulário', async ({ client }) => {
    const user = await makeUser({ email: 'maria@gmail.com', googleId: 'g-maria', name: 'Maria' })

    const response = await client.get('/perfil?bem-vindo=1').loginAs(user)

    response.assertStatus(200)
    response.assertTextIncludes('Boas-vindas')
    response.assertTextIncludes('Nome de exibição')
  })

  test('GET / é o acervo, com o nome da pessoa no topo', async ({ client }) => {
    const user = await makeUser({ email: 'maria@gmail.com', googleId: 'g-maria', name: 'Maria' })
    const response = await client.get('/').loginAs(user)
    response.assertStatus(200)
    response.assertTextIncludes('Maria')
    response.assertTextIncludes('<h1>Acervo</h1>')
  })

  test('menu mostra Convites e Pessoas só para admin', async ({ client, assert }) => {
    const leitor = await makeUser({ email: 'leo@gmail.com', googleId: 'g-leo' })
    const admin = await makeAdmin()

    const asLeitor = await client.get('/').loginAs(leitor)
    assert.notInclude(asLeitor.text(), '/admin/convites')

    const asAdmin = await client.get('/').loginAs(admin)
    assert.include(asAdmin.text(), '/admin/convites')
    assert.include(asAdmin.text(), '/admin/usuarios')
  })
})

async function stateOf(token: string) {
  const found = await findInvitationByToken(token)
  return found?.state
}

test('nenhum usuário é criado por abrir páginas públicas', async ({ client, assert }) => {
  await client.get('/entrar')
  await client.get('/convite/qualquer')
  await client.get('/privacidade')
  assert.lengthOf(await db.from('users').select('id'), 0)
})
