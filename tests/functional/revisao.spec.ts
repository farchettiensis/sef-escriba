import { readFile } from 'node:fs/promises'
import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import db from '@adonisjs/lucid/services/db'
import type Message from '#models/message'
import Segment from '#models/segment'
import type User from '#models/user'
import Version from '#models/version'
import { ENGINE, toSegments } from '#services/transcription'
import { parseTranscript } from '#services/groq_client'
import { makeAdmin, makeMessage, makeUser } from '#tests/helpers'

/* Editor básico, versões e aprovação (#23): C10, C14, C19. */

const revisor = () =>
  makeUser({ email: 'revisor@example.com', role: 'revisor', googleId: 'g-r', name: 'Fernanda B.' })
const outro = () =>
  makeUser({ email: 'marta@example.com', role: 'revisor', googleId: 'g-m', name: 'Marta S.' })
const leitor = () => makeUser({ email: 'leitor@example.com', role: 'leitor', googleId: 'g-l' })

const DRAFT = ['Primeiro trecho.', 'Segundo trecho com Cardec.', 'Terceiro trecho.']

async function draftTexts(messageId: string) {
  const segments = await Segment.query().where('message_id', messageId).orderBy('position')
  return segments.map((one) => one.text)
}

async function draftText(messageId: string, position: number) {
  const texts = await draftTexts(messageId)
  return texts[position]
}

/** Espera o pedido e confere o status. */
async function expectStatus(
  request: PromiseLike<{ assertStatus(status: number): void }>,
  status: number
) {
  const response = await request
  response.assertStatus(status)
  return response
}

async function auditActions(messageId: string) {
  const rows = await db
    .from('audit_events')
    .where('subject_id', messageId)
    .orderBy('created_at')
    .orderBy('id')
  return rows.map((row) => row.action as string)
}

/** Abre a revisão como `user` e devolve a mensagem relida. */
async function open(client: ApiClient, user: User, message: Message) {
  const response = await client.get(`/mensagens/${message.id}/revisao`).loginAs(user)
  response.assertStatus(200)
  await message.refresh()
  return response
}

function post(client: ApiClient, user: User, path: string, body: Record<string, unknown> = {}) {
  return client.post(path).loginAs(user).withCsrfToken().json(body)
}

function save(client: ApiClient, user: User, message: Message, revisao: number, texto: string) {
  return post(client, user, `/mensagens/${message.id}/rascunho`, {
    revisao,
    trechos: [{ posicao: 1, texto }],
  })
}

const conclude = (client: ApiClient, user: User, message: Message, revisao: number) =>
  post(client, user, `/mensagens/${message.id}/versoes`, { revisao })

const approve = (client: ApiClient, user: User, message: Message, revisao: number, versao = 1) =>
  post(client, user, `/mensagens/${message.id}/aprovar`, { revisao, versao })

test.group('revisão: abrir e assumir (C10, C19)', () => {
  test('abrir uma mensagem pronta a põe em revisão, com quem abriu', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })

    const response = await open(client, user, message)

    assert.equal(message.status, 'em_revisao')
    assert.equal(message.editingBy, user.id)
    assert.isNotNull(message.editingSince)
    assert.include(response.text(), 'Segundo trecho com Cardec.')
    assert.include(response.text(), 'contenteditable')
    /* Sem este atributo, public/js/revisao.js não liga o salvamento automático. */
    assert.match(response.text(), /data-revisao[^>]*data-editando/)
    assert.deepEqual(await auditActions(message.id), ['message_review_started'])
  })

  test('quem já revisa abre de novo sem nova auditoria', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    await open(client, user, message)
    assert.deepEqual(await auditActions(message.id), ['message_review_started'])
  })

  test('outro revisor vê quem está revisando, sem editar, e pode assumir', async ({
    client,
    assert,
  }) => {
    const fernanda = await revisor()
    const marta = await outro()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, marta, message)

    const response = await open(client, fernanda, message)
    assert.include(response.text(), 'Marta S. está revisando esta mensagem')
    assert.notInclude(response.text(), 'contenteditable')
    assert.notMatch(response.text(), /data-revisao[^>]*data-editando/)
    assert.equal(message.editingBy, marta.id)

    const taken = await post(client, fernanda, `/mensagens/${message.id}/revisao/assumir`)
    taken.assertStatus(200)
    await message.refresh()
    assert.equal(message.editingBy, fernanda.id)

    const event = await db
      .from('audit_events')
      .where('action', 'message_review_taken')
      .where('subject_id', message.id)
      .firstOrFail()
    assert.equal(event.actor_id, fernanda.id)
    assert.deepEqual(event.data, { from: marta.id })
  })

  test('quem perdeu a revisão não salva mais: 409 dizendo quem assumiu', async ({ client }) => {
    const fernanda = await revisor()
    const marta = await outro()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, fernanda, message)
    await post(client, marta, `/mensagens/${message.id}/revisao/assumir`)

    const response = await save(client, fernanda, message, message.draftRevision, 'Por cima.')
    response.assertStatus(409)
    response.assertBodyContains({ motivo: 'assumida', por: 'Marta S.' })
  })

  test('mensagem que ainda processa ou falhou não abre a revisão: volta à leitura', async ({
    client,
  }) => {
    const user = await revisor()
    for (const status of ['enviada', 'processando', 'falhou'] as const) {
      const message = await makeMessage({ status })
      const response = await client
        .get(`/mensagens/${message.id}/revisao`)
        .loginAs(user)
        .redirects(0)
      response.assertStatus(302)
      response.assertHeader('location', `/mensagens/${message.id}`)
    }
  })

  test('mensagem excluída, inexistente ou de id inválido é 404', async ({ client }) => {
    const user = await revisor()
    const deleted = await makeMessage({ deleted: true, draft: DRAFT })
    for (const id of [deleted.id, '00000000-0000-4000-8000-000000000000']) {
      const response = await client.get(`/mensagens/${id}/revisao`).loginAs(user)
      response.assertStatus(404)
    }
    const invalid = await client.get('/mensagens/nao-e-uuid/revisao').loginAs(user)
    invalid.assertStatus(404)
  })

  test('o texto do rascunho sai escapado no editor (C20)', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: ['<script>alert(1)</script>'] })
    const response = await open(client, user, message)
    assert.notInclude(response.text(), '<script>alert(1)</script>')
    assert.include(response.text(), '&lt;script&gt;alert(1)&lt;/script&gt;')
  })

  test('o editor agrupa as linhas em parágrafos, uma por segmento, com a escuta (#68)', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const sentence = (n: number) => `Frase ${n} ` + 'palavra '.repeat(22) + 'fim.'
    const message = await makeMessage({ status: 'pronta', draft: [0, 1, 2, 3, 4].map(sentence) })
    const response = await open(client, user, message)
    const html = response.text()
    assert.equal(html.match(/class="paragrafo-edicao"/g)?.length, 2)
    assert.equal(html.match(/data-trecho>/g)?.length, 5)
    for (const position of [0, 1, 2, 3, 4]) {
      assert.include(
        html,
        `class="segmento" data-inicio="${position * 10_000}" data-posicao="${position}"`
      )
    }
    assert.include(html, 'aria-label="Ouvir a partir de 0:40"')
    assert.include(html, `data-tela="edicao" data-mensagem="${message.id}"`)
    assert.include(html, '/js/continuidade.js')
  })
})

test.group('revisão: papéis (C14)', () => {
  test('leitor recebe 403 em toda rota da revisão e das versões', async ({ client, assert }) => {
    const user = await leitor()
    const message = await makeMessage({ status: 'em_revisao', draft: DRAFT, approved: DRAFT })
    const before = await draftTexts(message.id)

    for (const path of ['/revisao', '/versoes', '/versoes/1']) {
      const response = await client.get(`/mensagens/${message.id}${path}`).loginAs(user)
      response.assertStatus(403)
    }
    for (const path of [
      '/rascunho',
      '/rascunho/descartar',
      '/revisao/assumir',
      '/versoes',
      '/aprovar',
      '/voltar-para-revisao',
    ]) {
      const response = await post(client, user, `/mensagens/${message.id}${path}`, {
        revisao: 0,
        versao: 1,
        trechos: [{ posicao: 0, texto: 'Mudado pelo leitor.' }],
      })
      response.assertStatus(403)
    }
    assert.deepEqual(await draftTexts(message.id), before)
    assert.deepEqual(await auditActions(message.id), [])
  })

  test('admin revisa como o revisor', async ({ client, assert }) => {
    const admin = await makeAdmin()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, admin, message)
    const response = await save(client, admin, message, 0, 'Corrigido pelo admin.')
    response.assertStatus(200)
    assert.equal(await draftText(message.id, 1), 'Corrigido pelo admin.')
  })
})

test.group('revisão: salvar o rascunho (C19)', () => {
  test('grava os trechos alterados e incrementa a revisão', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)

    const response = await save(client, user, message, 0, '  Segundo trecho com Kardec. ')
    response.assertStatus(200)
    response.assertBodyContains({ revisao: 1 })

    await message.refresh()
    assert.equal(message.draftRevision, 1)
    assert.deepEqual(await draftTexts(message.id), [
      'Primeiro trecho.',
      'Segundo trecho com Kardec.',
      'Terceiro trecho.',
    ])
    const event = await db.from('audit_events').where('action', 'message_draft_saved').firstOrFail()
    assert.deepEqual(event.data, { revision: 1, positions: [1] })
    assert.notInclude(JSON.stringify(event.data), 'Kardec')
  })

  test('esvaziar um trecho o grava vazio e o tira da leitura', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)

    /* O bodyparser converte "" e só espaços em null; os dois valem como trecho vazio. */
    const empty = await save(client, user, message, 0, '')
    empty.assertStatus(200)
    const blank = await save(client, user, message, 1, '   ')
    blank.assertStatus(200)
    assert.deepEqual(await draftTexts(message.id), ['Primeiro trecho.', '', 'Terceiro trecho.'])

    const reading = await client.get(`/mensagens/${message.id}`).loginAs(user)
    reading.assertStatus(200)
    assert.include(reading.text(), 'Primeiro trecho.')
    assert.include(reading.text(), 'Terceiro trecho.')
    assert.equal(reading.text().match(/class="trecho"/g)?.length, 2)
  })

  test('conflito: revisão antiga recebe 409 e nada é gravado por cima', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    await expectStatus(save(client, user, message, 0, 'Salvo na outra aba.'), 200)

    const stale = await save(client, user, message, 0, 'Aba antiga.')
    stale.assertStatus(409)
    stale.assertBodyContains({ motivo: 'conflito' })
    assert.include(stale.body().erro, 'não foram salvas')

    await message.refresh()
    assert.equal(message.draftRevision, 1)
    assert.equal(await draftText(message.id, 1), 'Salvo na outra aba.')
  })

  test('vários trechos num pedido só; a mesma posição repetida vale a última', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    const response = await post(client, user, `/mensagens/${message.id}/rascunho`, {
      revisao: 0,
      trechos: [
        { posicao: 2, texto: 'Primeira tentativa.' },
        { posicao: 0, texto: 'Zero.' },
        { posicao: 2, texto: 'Dois.' },
      ],
    })
    response.assertStatus(200)
    assert.deepEqual(await draftTexts(message.id), ['Zero.', DRAFT[1], 'Dois.'])
  })

  test('trecho que não existe é recusado sem gravar nada', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    const response = await post(client, user, `/mensagens/${message.id}/rascunho`, {
      revisao: 0,
      trechos: [
        { posicao: 0, texto: 'Mudou.' },
        { posicao: 9, texto: 'Não existe.' },
      ],
    })
    response.assertStatus(422)
    await message.refresh()
    assert.equal(message.draftRevision, 0)
    assert.equal(await draftText(message.id, 0), 'Primeiro trecho.')
  })

  test('corpo fora do formato é 422', async ({ client }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    for (const body of [
      {},
      { revisao: 'x', trechos: [] },
      { revisao: 0, trechos: [{ posicao: -1, texto: 'a' }] },
      { revisao: 0, trechos: [{ posicao: 0 }] },
    ]) {
      const response = await post(client, user, `/mensagens/${message.id}/rascunho`, body)
      response.assertStatus(422)
    }
  })

  test('mensagem aprovada não aceita rascunho', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'aprovada', draft: DRAFT, approved: DRAFT })
    const response = await save(client, user, message, 0, 'Mudança.')
    response.assertStatus(409)
    assert.equal(await draftText(message.id, 1), DRAFT[1])
  })
})

/** Grava o bruto do motor (fixture da Groq) e devolve os textos que ele gera. */
async function storeEngine(message: Message) {
  const payload = JSON.parse(await readFile('tests/fixtures/groq/sucesso.json', 'utf8'))
  await db.table('engine_transcripts').insert({
    message_id: message.id,
    engine: ENGINE,
    payload: JSON.stringify(payload),
    created_at: new Date(),
  })
  return toSegments(await parseTranscript(payload)).map((one) => one.text)
}

const discard = (client: ApiClient, user: User, message: Message, body: Record<string, unknown>) =>
  post(client, user, `/mensagens/${message.id}/rascunho/descartar`, body)

async function discardEvent(messageId: string) {
  return db
    .from('audit_events')
    .where('action', 'message_draft_discarded')
    .where('subject_id', messageId)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .firstOrFail()
}

async function versionRows(messageId: string) {
  const rows = await Version.query().where('message_id', messageId).orderBy('number')
  return rows.map((one) => ({ id: one.id, number: one.number, segments: one.segments }))
}

test.group('revisão: descartar (C10, C19)', () => {
  test('sem versão, volta ao resultado do motor', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    const engine = await storeEngine(message)
    await open(client, user, message)
    await expectStatus(save(client, user, message, 0, 'Alterado.'), 200)

    const response = await discard(client, user, message, { revisao: 1 })
    response.assertStatus(200)
    assert.deepEqual(await draftTexts(message.id), engine)
    await message.refresh()
    assert.equal(message.draftRevision, 2)
    const event = await discardEvent(message.id)
    assert.deepEqual(event.data, { revision: 2, destino: 'transcricao', toVersion: null })
  })

  test('com versão e sem destino, volta à última versão', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    await expectStatus(save(client, user, message, 0, 'Versão um.'), 200)
    await expectStatus(conclude(client, user, message, 1), 200)
    await expectStatus(save(client, user, message, 2, 'Depois da versão.'), 200)

    const response = await discard(client, user, message, { revisao: 3 })
    response.assertStatus(200)
    assert.equal(await draftText(message.id, 1), 'Versão um.')
    const event = await discardEvent(message.id)
    assert.deepEqual(event.data, { revision: 4, destino: 'versao', toVersion: 1 })
  })

  test('com versões concluídas, o destino "transcricao" volta ao motor sem mexer nas versões', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    const engine = await storeEngine(message)
    await open(client, user, message)
    await expectStatus(save(client, user, message, 0, 'Versão um.'), 200)
    await expectStatus(conclude(client, user, message, 1), 200)
    const before = await versionRows(message.id)

    /* Rascunho igual à última versão: o estado "concluída" também volta ao motor. */
    const response = await discard(client, user, message, { revisao: 2, destino: 'transcricao' })
    response.assertStatus(200)
    response.assertBodyContains({ revisao: 3 })

    assert.deepEqual(await draftTexts(message.id), engine)
    assert.deepEqual(await versionRows(message.id), before)
    await message.refresh()
    assert.equal(message.status, 'em_revisao')
    assert.equal(message.editingBy, user.id)
    const event = await discardEvent(message.id)
    assert.deepEqual(event.data, { revision: 3, destino: 'transcricao', toVersion: null })
    /* Sem texto da mensagem na auditoria (C10). */
    assert.notInclude(JSON.stringify(event.data), engine[0])
  })

  test('depois de voltar à transcrição, concluir grava a versão seguinte e aprovar aponta para ela', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    const engine = await storeEngine(message)
    await open(client, user, message)
    await expectStatus(conclude(client, user, message, 0), 200)
    await expectStatus(approve(client, user, message, 1, 1), 200)
    await message.refresh()
    const first = message.approvedVersionId
    await expectStatus(post(client, user, `/mensagens/${message.id}/voltar-para-revisao`), 200)
    await message.refresh()

    await expectStatus(
      discard(client, user, message, { revisao: message.draftRevision, destino: 'transcricao' }),
      200
    )
    await message.refresh()
    /* A aprovada continua valendo para o leitor. */
    assert.equal(message.approvedVersionId, first)
    const reader = await leitor()
    const reading = await client.get(`/mensagens/${message.id}`).loginAs(reader)
    assert.include(reading.text(), DRAFT[1])
    assert.notInclude(reading.text(), engine[0])

    const concluded = await conclude(client, user, message, message.draftRevision)
    concluded.assertStatus(200)
    concluded.assertBodyContains({ versao: 2 })
    await message.refresh()
    await expectStatus(approve(client, user, message, message.draftRevision, 2), 200)

    await message.refresh()
    const versions = await Version.query().where('message_id', message.id).orderBy('number')
    assert.deepEqual(
      versions.map((one) => one.number),
      [1, 2]
    )
    assert.equal(message.approvedVersionId, versions[1].id)
    assert.deepEqual(
      versions[1].segments.map((one) => one.text),
      engine
    )
  })

  test('sem o bruto do motor, o destino "transcricao" é 422 sem gravar', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    await expectStatus(conclude(client, user, message, 0), 200)

    const response = await discard(client, user, message, { revisao: 1, destino: 'transcricao' })
    response.assertStatus(422)
    response.assertBodyContains({ motivo: 'sem_transcricao' })
    assert.deepEqual(await draftTexts(message.id), DRAFT)
    await message.refresh()
    assert.equal(message.draftRevision, 1)
    assert.notInclude(await auditActions(message.id), 'message_draft_discarded')
  })

  test('destino inválido é 422, sem gravar', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await storeEngine(message)
    await open(client, user, message)
    await expectStatus(save(client, user, message, 0, 'Novo.'), 200)

    for (const destino of ['motor', 'Transcricao', 1, ['transcricao']]) {
      const response = await discard(client, user, message, { revisao: 1, destino })
      response.assertStatus(422)
    }
    assert.equal(await draftText(message.id, 1), 'Novo.')
    await message.refresh()
    assert.equal(message.draftRevision, 1)
    assert.notInclude(await auditActions(message.id), 'message_draft_discarded')
  })

  test('com revisão antiga, 409, em qualquer destino', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await storeEngine(message)
    await open(client, user, message)
    await expectStatus(save(client, user, message, 0, 'Novo.'), 200)
    await expectStatus(discard(client, user, message, { revisao: 0 }), 409)
    await expectStatus(discard(client, user, message, { revisao: 0, destino: 'transcricao' }), 409)
    assert.equal(await draftText(message.id, 1), 'Novo.')
    assert.notInclude(await auditActions(message.id), 'message_draft_discarded')
  })

  test('quem não está revisando recebe 409 e nada muda', async ({ client, assert }) => {
    const fernanda = await revisor()
    const marta = await outro()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await storeEngine(message)
    await open(client, marta, message)

    const response = await discard(client, fernanda, message, {
      revisao: 0,
      destino: 'transcricao',
    })
    response.assertStatus(409)
    response.assertBodyContains({ motivo: 'assumida' })
    assert.deepEqual(await draftTexts(message.id), DRAFT)
  })

  test('mensagem aprovada não volta à transcrição', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'aprovada', draft: DRAFT, approved: DRAFT })
    await storeEngine(message)
    const response = await discard(client, user, message, { revisao: 0, destino: 'transcricao' })
    response.assertStatus(409)
    assert.deepEqual(await draftTexts(message.id), DRAFT)
  })

  test('leitor recebe 403 ao voltar à transcrição, e nada muda', async ({ client, assert }) => {
    const user = await leitor()
    const message = await makeMessage({ status: 'em_revisao', draft: DRAFT, approved: DRAFT })
    await storeEngine(message)
    const before = await versionRows(message.id)
    const response = await discard(client, user, message, { revisao: 0, destino: 'transcricao' })
    response.assertStatus(403)
    assert.deepEqual(await draftTexts(message.id), DRAFT)
    assert.deepEqual(await versionRows(message.id), before)
    assert.deepEqual(await auditActions(message.id), [])
  })
})

test.group('revisão: tela do descartar', () => {
  test('sem versão, a confirmação só volta à transcrição automática', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    const response = await open(client, user, message)
    const html = response.text()
    assert.include(html, 'O texto volta à transcrição automática')
    assert.notMatch(html, /data-destino="versao"/)
    assert.notInclude(html, 'data-confirmar="transcricao"')
  })

  test('com alterações desde a versão, a confirmação oferece as duas saídas', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await storeEngine(message)
    await open(client, user, message)
    await expectStatus(conclude(client, user, message, 0), 200)
    await expectStatus(save(client, user, message, 1, 'Mudança.'), 200)

    const page = await open(client, user, message)
    const html = page.text()
    assert.match(html, /data-descartar data-destino="versao"[^>]*>Voltar à versão 1</)
    assert.match(
      html,
      /data-descartar data-destino="transcricao"[^>]*>Voltar à transcrição automática</
    )
    assert.include(html, 'A versão concluída continua no histórico')
  })

  test('igual à última versão, ainda há como voltar à transcrição, com confirmação', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await storeEngine(message)
    await open(client, user, message)
    await expectStatus(conclude(client, user, message, 0), 200)
    await expectStatus(approve(client, user, message, 1, 1), 200)
    await expectStatus(post(client, user, `/mensagens/${message.id}/voltar-para-revisao`), 200)

    const page = await open(client, user, message)
    const html = page.text()
    /* O botão fica no grupo "concluida", visível quando o rascunho é igual à versão. */
    assert.match(
      html,
      /data-grupo="concluida"(?![^>]*hidden)[^>]*>\s*<button[^>]*data-abrir="transcricao"/
    )
    assert.include(html, 'data-confirmar="transcricao"')
    assert.include(html, 'os leitores continuam vendo a versão 1')
  })

  test('sem o bruto do motor, ou com a última versão igual a ele, só volta à versão', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const bare = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, bare)
    await expectStatus(conclude(client, user, bare, 0), 200)
    await expectStatus(save(client, user, bare, 1, 'Mudança.'), 200)
    const withoutEngine = await open(client, user, bare)
    assert.notInclude(withoutEngine.text(), 'data-destino="transcricao"')
    assert.notInclude(withoutEngine.text(), 'data-abrir="transcricao"')
    assert.match(withoutEngine.text(), /data-descartar data-destino="versao"/)

    /* A versão 1 é o próprio texto do motor: voltar a ele não mudaria nada. */
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await storeEngine(message)
    await open(client, user, message)
    await expectStatus(discard(client, user, message, { revisao: 0, destino: 'transcricao' }), 200)
    await expectStatus(conclude(client, user, message, 1), 200)
    const same = await open(client, user, message)
    assert.notInclude(same.text(), 'data-abrir="transcricao"')
    assert.notInclude(same.text(), 'data-destino="transcricao"')
  })
})

test.group('revisão: concluir e versões (C19)', () => {
  test('concluir grava a versão seguinte com o instantâneo e o autor', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    await expectStatus(save(client, user, message, 0, 'Com Kardec.'), 200)

    const response = await conclude(client, user, message, 1)
    response.assertStatus(200)
    response.assertBodyContains({ versao: 1, revisao: 2 })

    const version = await Version.query().where('message_id', message.id).firstOrFail()
    assert.equal(version.number, 1)
    assert.equal(version.authorId, user.id)
    assert.deepEqual(
      version.segments.map((one) => one.text),
      ['Primeiro trecho.', 'Com Kardec.', 'Terceiro trecho.']
    )
    const event = await db
      .from('audit_events')
      .where('action', 'message_version_created')
      .firstOrFail()
    assert.deepEqual(event.data, { versionId: version.id, number: 1 })
  })

  test('concluir sem mudança desde a última versão é recusado', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    await expectStatus(conclude(client, user, message, 0), 200)
    const again = await conclude(client, user, message, 1)
    again.assertStatus(422)
    assert.lengthOf(await Version.query().where('message_id', message.id), 1)
  })

  test('concluir com revisão antiga é 409, sem versão', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    await expectStatus(save(client, user, message, 0, 'Novo.'), 200)
    await expectStatus(conclude(client, user, message, 0), 409)
    assert.lengthOf(await Version.query().where('message_id', message.id), 0)
  })

  test('a versão não muda depois de criada, nem com o rascunho editado', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    await expectStatus(conclude(client, user, message, 0), 200)
    await expectStatus(save(client, user, message, 1, 'Depois da versão.'), 200)

    const version = await Version.query().where('message_id', message.id).firstOrFail()
    assert.deepEqual(
      version.segments.map((one) => one.text),
      DRAFT
    )
    version.segments = []
    await assert.rejects(() => version.save(), 'Registro imutável')
    await assert.rejects(
      () => db.from('versions').where('id', version.id).update({ number: 9 }),
      /imutável/
    )
  })

  test('lista as versões com autor e data, e mostra uma', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    await expectStatus(conclude(client, user, message, 0), 200)
    await expectStatus(save(client, user, message, 1, 'Segunda versão.'), 200)
    await expectStatus(conclude(client, user, message, 2), 200)

    const list = await client.get(`/mensagens/${message.id}/versoes`).loginAs(user)
    list.assertStatus(200)
    assert.include(list.text(), 'Versão 2')
    assert.include(list.text(), 'Versão 1')
    assert.include(list.text(), 'Fernanda B.')
    assert.include(list.text(), 'Segunda versão.')

    const first = await client.get(`/mensagens/${message.id}/versoes/1`).loginAs(user)
    first.assertStatus(200)
    assert.include(first.text(), DRAFT[1])
    assert.notInclude(first.text(), 'Segunda versão.')

    const missing = await client.get(`/mensagens/${message.id}/versoes/7`).loginAs(user)
    missing.assertStatus(404)
    const invalid = await client.get(`/mensagens/${message.id}/versoes/abc`).loginAs(user)
    invalid.assertStatus(404)
  })
})

test.group('revisão: aprovar e voltar para revisão (C10, C19)', () => {
  test('aprovar sem versão é recusado', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)

    const response = await approve(client, user, message, 0)
    response.assertStatus(422)
    await message.refresh()
    assert.equal(message.status, 'em_revisao')
    assert.isNull(message.approvedVersionId)
  })

  test('aprovar com o rascunho diferente da última versão é recusado', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    await expectStatus(conclude(client, user, message, 0), 200)
    await expectStatus(save(client, user, message, 1, 'Mudou depois.'), 200)

    const response = await approve(client, user, message, 2)
    response.assertStatus(422)
    await message.refresh()
    assert.equal(message.status, 'em_revisao')
  })

  test('aprovar grava a última versão e muda o estado, na mesma transação', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    await expectStatus(conclude(client, user, message, 0), 200)

    const response = await approve(client, user, message, 1)
    response.assertStatus(200)

    await message.refresh()
    const version = await Version.query().where('message_id', message.id).firstOrFail()
    assert.equal(message.status, 'aprovada')
    assert.equal(message.approvedVersionId, version.id)
    assert.isNull(message.editingBy)
    const event = await db.from('audit_events').where('action', 'message_approved').firstOrFail()
    assert.deepEqual(event.data, { versionId: version.id, number: 1 })
  })

  test('aprovar outra versão que não a última é 409', async ({ client, assert }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    await expectStatus(conclude(client, user, message, 0), 200)
    const response = await approve(client, user, message, 1, 2)
    response.assertStatus(409)
    await message.refresh()
    assert.equal(message.status, 'em_revisao')
  })

  test('reabrir, concluir uma versão nova e aprovar aponta para a nova', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    await expectStatus(conclude(client, user, message, 0), 200)
    await expectStatus(approve(client, user, message, 1, 1), 200)
    await message.refresh()
    const first = message.approvedVersionId

    const reopened = await post(client, user, `/mensagens/${message.id}/voltar-para-revisao`)
    reopened.assertStatus(200)
    await message.refresh()
    assert.equal(message.status, 'em_revisao')
    assert.equal(message.approvedVersionId, first)
    assert.equal(message.editingBy, user.id)

    await expectStatus(save(client, user, message, message.draftRevision, 'Texto novo.'), 200)
    await message.refresh()
    await expectStatus(conclude(client, user, message, message.draftRevision), 200)
    await message.refresh()
    await expectStatus(approve(client, user, message, message.draftRevision, 2), 200)

    await message.refresh()
    const versions = await Version.query().where('message_id', message.id).orderBy('number')
    assert.lengthOf(versions, 2)
    assert.equal(versions[0].id, first)
    assert.equal(message.approvedVersionId, versions[1].id)
    assert.equal(message.status, 'aprovada')

    const reader = await leitor()
    const page = await client.get(`/mensagens/${message.id}`).loginAs(reader)
    assert.include(page.text(), 'Texto novo.')

    const actions = await auditActions(message.id)
    assert.includeMembers(actions, ['message_reopened', 'message_approved'])
  })

  test('voltar para revisão só sai de aprovada', async ({ client }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'pronta', draft: DRAFT })
    await open(client, user, message)
    const response = await post(client, user, `/mensagens/${message.id}/voltar-para-revisao`)
    response.assertStatus(409)
  })

  test('aprovada abre a revisão só para leitura, com "Voltar para revisão"', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const message = await makeMessage({ status: 'aprovada', draft: DRAFT, approved: DRAFT })
    const response = await open(client, user, message)
    assert.notInclude(response.text(), 'contenteditable')
    assert.include(response.text(), 'Voltar para revisão')
    assert.equal(message.status, 'aprovada')
    assert.isNull(message.editingBy)
  })
})

test.group('revisão: caminhos até ela', () => {
  test('a leitura leva o revisor à revisão; o leitor não vê o caminho', async ({
    client,
    assert,
  }) => {
    const message = await makeMessage({ status: 'aprovada', draft: DRAFT, approved: DRAFT })
    const review = await client.get(`/mensagens/${message.id}`).loginAs(await revisor())
    assert.include(review.text(), `href="/mensagens/${message.id}/revisao">Editar transcrição</a>`)
    const read = await client.get(`/mensagens/${message.id}`).loginAs(await leitor())
    assert.notInclude(read.text(), '/revisao')
  })

  test('no acervo, a pronta oferece leitura e atalho para a revisão', async ({
    client,
    assert,
  }) => {
    const ready = await makeMessage({ status: 'pronta', draft: DRAFT })
    const approved = await makeMessage({ status: 'aprovada', draft: DRAFT, approved: DRAFT })
    const page = await client.get('/').loginAs(await revisor())
    assert.include(page.text(), `href="/mensagens/${ready.id}"`)
    assert.include(page.text(), `href="/mensagens/${ready.id}/revisao"`)
    assert.include(page.text(), `href="/mensagens/${approved.id}"`)
    assert.notInclude(page.text(), `href="/mensagens/${approved.id}/revisao"`)
  })
})
