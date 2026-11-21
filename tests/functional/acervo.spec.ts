import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import type User from '#models/user'
import { DateTime } from 'luxon'
import { REJECTIONS } from '#services/ffmpeg'
import { GAVE_UP } from '#jobs/transcribe'
import { RETRIES_PER_DAY } from '#services/retry'
import { today } from '#services/uploads'
import { makeAdmin, makeMessage, makeUser } from '#tests/helpers'

/* Acervo (#22): a lista por reunião, por papel (C13), com o texto escapado (C20). */

async function pageText(client: ApiClient, path: string, user: User) {
  const response = await client.get(path).loginAs(user)
  return response.text()
}

const revisor = () => makeUser({ email: 'revisor@example.com', role: 'revisor', googleId: 'g-r' })
const leitor = () => makeUser({ email: 'leitor@example.com', role: 'leitor', googleId: 'g-l' })

test.group('acervo', () => {
  test('reuniões mais recentes primeiro, com as mensagens de cada uma', async ({
    client,
    assert,
  }) => {
    await makeMessage({ heldOn: '2026-10-28', title: 'Perdoar não é esquecer' })
    await makeMessage({ heldOn: '2026-11-11', title: 'A autoridade cristã' })
    await makeMessage({ heldOn: '2026-11-04', title: 'O trabalho que nos cabe' })

    const response = await client.get('/').loginAs(await revisor())
    response.assertStatus(200)
    const html = response.text()
    const order = ['11 de novembro de 2026', '4 de novembro de 2026', '28 de outubro de 2026'].map(
      (day) => html.indexOf(day)
    )
    assert.isAbove(order[0], -1)
    assert.deepEqual(
      [...order].sort((a, b) => a - b),
      order
    )
    assert.isBelow(html.indexOf('11 de novembro'), html.indexOf('A autoridade cristã'))
    assert.isBelow(html.indexOf('A autoridade cristã'), html.indexOf('4 de novembro'))
    assert.include(html, 'Quarta, 11 de novembro de 2026')
  })

  test('revisor vê a situação de cada uma e quantas esperam revisão', async ({ client }) => {
    await makeMessage({ status: 'pronta', title: 'Pronta' })
    await makeMessage({ status: 'processando', title: 'Processando' })
    await makeMessage({ status: 'aprovada', title: 'Aprovada', approved: ['Texto.'] })

    const response = await client.get('/').loginAs(await revisor())
    response.assertTextIncludes('3 mensagens de 1 reunião. 1 espera revisão.')
    response.assertTextIncludes('Pronta para revisão')
    response.assertTextIncludes('Transcrevendo')
    response.assertTextIncludes('Aprovada')
    response.assertTextIncludes('href="/enviar"')
  })

  test('em envio ou excluída não aparece para ninguém', async ({ client, assert }) => {
    await makeMessage({ status: 'enviando', title: 'Ainda subindo' })
    await makeMessage({ title: 'Na lixeira', deleted: true, approved: ['x'], status: 'aprovada' })
    await makeMessage({ title: 'Visível' })

    for (const user of [await revisor(), await makeAdmin()]) {
      const html = await pageText(client, '/', user)
      assert.include(html, 'Visível')
      assert.notInclude(html, 'Ainda subindo')
      assert.notInclude(html, 'Na lixeira')
    }
  })

  test('leitor vê só o que tem versão aprovada, inclusive o que voltou para revisão (C13)', async ({
    client,
    assert,
  }) => {
    await makeMessage({ status: 'pronta', title: 'Rascunho novo', heldOn: '2026-11-04' })
    await makeMessage({ status: 'falhou', title: 'Falhou', failureReason: GAVE_UP })
    await makeMessage({ status: 'aprovada', title: 'Aprovada', approved: ['a'] })
    await makeMessage({ status: 'em_revisao', title: 'Voltou para revisão', approved: ['b'] })

    const response = await client.get('/').loginAs(await leitor())
    const html = response.text()
    assert.include(html, 'Aprovada')
    assert.include(html, 'Voltou para revisão')
    assert.notInclude(html, 'Rascunho novo')
    assert.notInclude(html, 'Falhou')
    /* Nem a reunião só com rascunho, nem que há algo em revisão. */
    assert.notInclude(html, '4 de novembro')
    assert.notInclude(html, 'Em revisão')
    assert.notInclude(html, 'espera')
    assert.include(html, '2 mensagens aprovadas de 1 reunião.')
    assert.notInclude(html, 'href="/enviar"')
    assert.notInclude(html, 'data-renomear-linha')
  })

  test('acervo vazio: revisor é convidado a enviar; leitor, a esperar', async ({ client }) => {
    const asRevisor = await client.get('/').loginAs(await revisor())
    asRevisor.assertTextIncludes('Nenhuma mensagem no acervo ainda')
    asRevisor.assertTextIncludes('href="/enviar"')

    await makeMessage({ status: 'pronta' })
    const asLeitor = await client.get('/').loginAs(await leitor())
    asLeitor.assertTextIncludes('Nenhuma mensagem aprovada ainda')
  })

  test('renomear pela lista preserva a reunião e a posição mesmo se enviar uma data', async ({
    client,
    assert,
  }) => {
    const message = await makeMessage({ title: 'Gravação' })
    message.position = 4
    await message.save()
    const path = `/mensagens/${message.id}/renomear`
    const user = await revisor()
    const payload = { titulo: '  Novo título  ', somenteTitulo: true, dataReuniao: '2026-10-28' }

    const archive = await client.get('/').loginAs(user)
    archive.assertTextIncludes('data-renomear-linha')
    archive.assertTextIncludes(`href="/mensagens/${message.id}"`)

    const denied = await client
      .post(path)
      .loginAs(await leitor())
      .withCsrfToken()
      .json(payload)
    denied.assertStatus(403)
    const invalid = await client
      .post(path)
      .loginAs(user)
      .withCsrfToken()
      .json({ ...payload, titulo: '  ' })
    invalid.assertStatus(422)
    const saved = await client.post(path).loginAs(user).withCsrfToken().json(payload)
    saved.assertStatus(200)
    saved.assertBody({ titulo: 'Novo título' })
    const meetingId = message.meetingId
    await message.refresh()
    assert.equal(message.title, 'Novo título')
    assert.equal(message.meetingId, meetingId)
    assert.equal(message.position, 4)
  })

  test('tentar de novo só quando adianta e ainda cabe no dia (C22)', async ({ client, assert }) => {
    const helps = await makeMessage({ status: 'falhou', failureReason: GAVE_UP })
    const file = await makeMessage({ status: 'falhou', failureReason: REJECTIONS.tooLong })
    const tired = await makeMessage({
      status: 'falhou',
      failureReason: GAVE_UP,
      attemptsToday: RETRIES_PER_DAY,
      attemptsOn: DateTime.fromISO(today()),
    })

    const html = await pageText(client, '/', await revisor())
    assert.include(html, `data-tentar="/mensagens/${helps.id}/tentar-de-novo"`)
    assert.notInclude(html, `/mensagens/${file.id}/tentar-de-novo`)
    assert.notInclude(html, `/mensagens/${tired.id}/tentar-de-novo`)
    assert.include(html, '/js/csrf.js')
  })

  test('enviada e processando pedem a situação sozinhas; as outras não', async ({
    client,
    assert,
  }) => {
    const waiting = await makeMessage({ status: 'enviada' })
    const working = await makeMessage({ status: 'processando' })
    const ready = await makeMessage({ status: 'pronta' })

    const html = await pageText(client, '/', await revisor())
    assert.include(html, `data-situacao="/mensagens/${waiting.id}/situacao"`)
    assert.include(html, `data-situacao="/mensagens/${working.id}/situacao"`)
    assert.notInclude(html, `data-situacao="/mensagens/${ready.id}/situacao"`)
    assert.include(html, '/js/situacao.js')
  })

  test('título e nome de arquivo com HTML aparecem escapados (C20)', async ({ client, assert }) => {
    await makeMessage({
      title: '<script>alert("título")</script>',
      originalFilename: '<img src=x onerror=alert(1)>.ogg',
    })
    const html = await pageText(client, '/', await revisor())
    assert.notInclude(html, '<script>alert')
    assert.notInclude(html, '<img src=x')
    assert.include(html, '&lt;script&gt;alert(&quot;título&quot;)&lt;/script&gt;')
    assert.include(html, '&lt;img src=x onerror=alert(1)&gt;.ogg')
  })

  test('dez reuniões por página, as mais antigas na seguinte', async ({ client, assert }) => {
    for (let day = 1; day <= 12; day++) {
      await makeMessage({ heldOn: `2026-10-${String(day).padStart(2, '0')}` })
    }
    const user = await revisor()

    const first = await pageText(client, '/', user)
    assert.include(first, '12 de outubro')
    assert.include(first, '3 de outubro')
    assert.notInclude(first, ', 2 de outubro de 2026')
    assert.include(first, 'Reuniões 1 a 10 de 12')
    assert.include(first, 'href="/?pagina=2"')

    const second = await pageText(client, '/?pagina=2', user)
    assert.include(second, ', 2 de outubro de 2026')
    assert.include(second, ', 1 de outubro de 2026')
    assert.notInclude(second, '3 de outubro')
    assert.include(second, 'Reuniões 11 a 12 de 12')

    const junk = await client.get('/?pagina=abc').loginAs(user)
    junk.assertStatus(200)
    junk.assertTextIncludes('12 de outubro')
  })
})
