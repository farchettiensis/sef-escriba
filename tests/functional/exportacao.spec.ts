import { randomUUID } from 'node:crypto'
import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import type Message from '#models/message'
import type User from '#models/user'
import { captureLogs, makeAdmin, makeMessage, makeUser } from '#tests/helpers'

/* Exportação e download (#24): C13 decide o texto, C25 a resposta, C17 o áudio original. */

const revisor = () => makeUser({ email: 'revisor@example.com', role: 'revisor', googleId: 'g-r' })
const leitor = () => makeUser({ email: 'leitor@example.com', role: 'leitor', googleId: 'g-l' })
const SIGNED = /signature=|X-Amz-Signature/
const FORMATS = ['txt', 'docx', 'srt'] as const

function exportPath(id: string, format: string, query = '') {
  return `/mensagens/${id}/exportar.${format}${query}`
}

async function get(client: ApiClient, path: string, user: User) {
  return client.get(path).loginAs(user).redirects(0)
}

async function expectStatus(client: ApiClient, path: string, user: User, status: number) {
  const response = await get(client, path, user)
  response.assertStatus(status)
}

async function pageText(client: ApiClient, path: string, user: User) {
  const response = await get(client, path, user)
  return response.text()
}

const reviewed = () =>
  makeMessage({
    title: 'A autoridade cristã',
    heldOn: '2026-11-11',
    status: 'em_revisao',
    approved: ['Texto aprovado pela revisão.', 'Segundo trecho aprovado.'],
    draft: ['Rascunho que ainda está sendo corrigido.'],
  })

test.group('exportação: o texto de cada papel (C13, C25)', () => {
  test('leitor exporta a versão aprovada, nunca o rascunho', async ({ client, assert }) => {
    const message = await reviewed()
    const response = await get(client, exportPath(message.id, 'txt'), await leitor())
    response.assertStatus(200)
    assert.include(response.text(), 'A autoridade cristã')
    assert.include(response.text(), 'Quarta, 11 de novembro de 2026')
    assert.include(response.text(), 'Texto aprovado pela revisão.')
    assert.notInclude(response.text(), 'Rascunho que ainda')
  })

  test('leitor recebe 404 no rascunho pedido e na mensagem sem versão aprovada', async ({
    client,
  }) => {
    const user = await leitor()
    const message = await reviewed()
    const draftOnly = await makeMessage({ status: 'pronta', draft: ['Rascunho.'] })
    for (const format of FORMATS) {
      await expectStatus(client, exportPath(message.id, format, '?rascunho=1'), user, 404)
      await expectStatus(client, exportPath(draftOnly.id, format), user, 404)
      await expectStatus(client, exportPath(draftOnly.id, format, '?rascunho=1'), user, 404)
    }
  })

  test('revisor exporta a aprovada por padrão e o rascunho quando pede', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const message = await reviewed()

    const approved = await get(client, exportPath(message.id, 'txt'), user)
    approved.assertStatus(200)
    assert.include(approved.text(), 'Texto aprovado pela revisão.')
    assert.notInclude(approved.text(), 'Rascunho que ainda')

    const draft = await get(client, exportPath(message.id, 'txt', '?rascunho=1'), user)
    draft.assertStatus(200)
    assert.include(draft.text(), 'Rascunho que ainda está sendo corrigido.')
    assert.notInclude(draft.text(), 'Texto aprovado')
    assert.include(draft.header('content-disposition') ?? '', ' - rascunho.txt')
  })

  test('sem versão aprovada, o revisor exporta só o rascunho', async ({ client }) => {
    const user = await makeAdmin()
    const message = await makeMessage({ status: 'pronta', draft: ['Rascunho.'] })
    await expectStatus(client, exportPath(message.id, 'txt'), user, 404)
    await expectStatus(client, exportPath(message.id, 'txt', '?rascunho=1'), user, 200)
  })

  test('rascunho sem texto não se exporta: 404, como sem versão aprovada', async ({ client }) => {
    const user = await revisor()
    for (const status of ['enviada', 'processando', 'falhou'] as const) {
      const message = await makeMessage({ status })
      await expectStatus(client, exportPath(message.id, 'txt', '?rascunho=1'), user, 404)
    }
  })

  test('ninguém exporta mensagem excluída, em envio, inexistente ou com id inválido', async ({
    client,
  }) => {
    const deleted = await makeMessage({ deleted: true, status: 'aprovada', approved: ['x'] })
    const uploading = await makeMessage({ status: 'enviando', converted: false })
    for (const user of [await leitor(), await revisor(), await makeAdmin()]) {
      for (const id of [deleted.id, uploading.id, randomUUID(), 'nao-e-uuid']) {
        for (const query of ['', '?rascunho=1']) {
          await expectStatus(client, exportPath(id, 'txt', query), user, 404)
        }
      }
    }
  })

  test('formato fora da lista não existe', async ({ client }) => {
    const message = await reviewed()
    await expectStatus(client, exportPath(message.id, 'html'), await revisor(), 404)
  })
})

test.group('exportação: a resposta (C25)', () => {
  test('cada formato sai como anexo, com tipo fixo e sem cache', async ({ client, assert }) => {
    const message = await reviewed()
    const user = await leitor()
    const types = {
      txt: 'text/plain; charset=utf-8',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      srt: 'application/x-subrip; charset=utf-8',
    }
    for (const format of FORMATS) {
      const response = await get(client, exportPath(message.id, format), user)
      response.assertStatus(200)
      assert.equal(response.header('content-type'), types[format])
      assert.equal(response.header('cache-control'), 'no-store')
      assert.equal(response.header('x-content-type-options'), 'nosniff')
      assert.equal(
        response.header('content-disposition') ?? '',
        `attachment; filename="2026-11-11 A autoridade crista.${format}"; ` +
          `filename*=UTF-8''2026-11-11%20A%20autoridade%20crist%C3%A3.${format}`
      )
    }
  })

  test('título com ../ e aspas sai saneado no nome do arquivo', async ({ client, assert }) => {
    const message = await makeMessage({
      title: '../../etc/"passwd"',
      status: 'aprovada',
      approved: ['Texto.'],
    })
    const response = await get(client, exportPath(message.id, 'txt'), await leitor())
    response.assertStatus(200)
    const header = response.header('content-disposition') ?? ''
    assert.include(header, 'filename="2026-11-11 .._.._etc__passwd_.txt"')
    assert.equal(header.match(/"/g)?.length, 2)
    assert.notInclude(header, '/')
  })

  test('com ?tempo=1, cada parágrafo leva o tempo do primeiro trecho', async ({
    client,
    assert,
  }) => {
    const message = await reviewed()
    const user = await leitor()
    const plain = await get(client, exportPath(message.id, 'txt'), user)
    const timed = await get(client, exportPath(message.id, 'txt', '?tempo=1'), user)
    assert.notInclude(plain.text(), '[0:10]')
    assert.include(timed.text(), '[0:00] Texto aprovado pela revisão. Segundo trecho aprovado.')
    assert.notInclude(timed.text(), '[0:10]')
  })

  test('SRT tem os tempos dos trechos', async ({ client, assert }) => {
    const message = await reviewed()
    const response = await get(client, exportPath(message.id, 'srt'), await leitor())
    assert.include(response.text(), '00:00:10,000 --> 00:00:19,000\r\nSegundo trecho aprovado.')
  })

  test('o log não leva o texto da mensagem (C23)', async ({ client, assert }) => {
    const message = await reviewed()
    const user = await revisor()
    const logs = await captureLogs(async () => {
      for (const format of FORMATS) {
        await get(client, exportPath(message.id, format, '?rascunho=1'), user)
        await get(client, exportPath(message.id, format), user)
      }
    })
    assert.include(logs, 'marcador de captura')
    assert.notInclude(logs, 'Texto aprovado')
    assert.notInclude(logs, 'Rascunho que ainda')
  })
})

test.group('download do áudio original (C13, C17)', () => {
  test('redireciona para a URL de 1 hora do original, como anexo e sem cache', async ({
    client,
    assert,
  }) => {
    const message = await makeMessage({
      status: 'aprovada',
      approved: ['Texto.'],
      originalFilename: 'reunião "11-11".ogg',
    })
    const response = await get(client, `/mensagens/${message.id}/audio/original`, await leitor())
    response.assertStatus(302)
    assert.equal(response.header('cache-control'), 'no-store')
    const location = response.header('location') ?? ''
    assert.match(location, new RegExp(`^/arquivos/local/mensagens/${message.id}/original\\.ogg\\?`))
    assert.match(location, SIGNED)
    const disposition = new URL(location, 'http://x').searchParams.get('disposition')
    assert.equal(
      disposition,
      `attachment; filename="reuniao _11-11_.ogg"; filename*=UTF-8''reuni%C3%A3o%20_11-11_.ogg`
    )
  })

  test('revisor e admin baixam o original de um rascunho; o leitor recebe 404', async ({
    client,
  }) => {
    const draft = await makeMessage({ status: 'pronta', draft: ['Rascunho.'] })
    const path = `/mensagens/${draft.id}/audio/original`
    await expectStatus(client, path, await revisor(), 302)
    await expectStatus(client, path, await makeAdmin(), 302)
    await expectStatus(client, path, await leitor(), 404)
  })

  test('ninguém baixa mensagem excluída, em envio ou inexistente', async ({ client }) => {
    const deleted = await makeMessage({ deleted: true, status: 'aprovada', approved: ['x'] })
    const uploading = await makeMessage({ status: 'enviando', converted: false })
    for (const user of [await revisor(), await makeAdmin()]) {
      for (const id of [deleted.id, uploading.id, randomUUID()]) {
        await expectStatus(client, `/mensagens/${id}/audio/original`, user, 404)
      }
    }
  })

  test('a URL assinada não vai para o log (C23)', async ({ client, assert }) => {
    const message = await makeMessage({ status: 'aprovada', approved: ['Texto.'] })
    let location = ''
    const logs = await captureLogs(async () => {
      const response = await get(client, `/mensagens/${message.id}/audio/original`, await leitor())
      location = response.header('location') ?? ''
    })
    assert.match(location, SIGNED)
    assert.include(logs, 'marcador de captura')
    assert.notMatch(logs, SIGNED)
  })
})

test.group('leitura: exportar e baixar na ficha', () => {
  test('todos veem "Exportar texto" e "Baixar o áudio original"', async ({ client, assert }) => {
    const message = await reviewed()
    for (const user of [await leitor(), await revisor()]) {
      const html = await pageText(client, `/mensagens/${message.id}`, user)
      assert.include(html, 'Exportar texto')
      assert.include(html, `href="/mensagens/${message.id}/audio/original"`)
      assert.include(html, 'Baixar o áudio original')
      assert.include(html, `action="/mensagens/${message.id}/exportar.docx"`)
      assert.include(html, `formaction="/mensagens/${message.id}/exportar.txt"`)
      assert.include(html, `formaction="/mensagens/${message.id}/exportar.srt"`)
      assert.include(html, 'Versão aprovada')
      assert.include(html, '/js/exportar.js')
    }
  })

  test('só o revisor vê a opção de exportar o rascunho', async ({ client, assert }) => {
    const message = await reviewed()
    const asReader = await pageText(client, `/mensagens/${message.id}`, await leitor())
    const asReviewer = await pageText(client, `/mensagens/${message.id}`, await revisor())
    assert.notInclude(asReader, 'name="rascunho"')
    assert.include(asReviewer, 'name="rascunho"')
  })

  test('sem versão aprovada, o revisor exporta o rascunho, e a tela diz isso', async ({
    client,
    assert,
  }) => {
    const message = await makeMessage({ status: 'pronta', draft: ['Rascunho.'] })
    const html = await pageText(client, `/mensagens/${message.id}`, await revisor())
    assert.include(html, '<input type="hidden" name="rascunho" value="1">')
    assert.include(html, 'Ainda não há versão aprovada')
  })

  test('com versão aprovada, o revisor exporta mesmo com o rascunho processando', async ({
    client,
    assert,
  }) => {
    const message = await makeMessage({ status: 'processando', approved: ['Aprovado.'] })
    const html = await pageText(client, `/mensagens/${message.id}`, await revisor())
    assert.include(html, 'Exportar texto')
    assert.notInclude(html, 'name="rascunho"')
  })

  test('sem texto ainda, não há o que exportar, mas o áudio se baixa', async ({
    client,
    assert,
  }) => {
    const message = await makeMessage({ status: 'processando' })
    const html = await pageText(client, `/mensagens/${message.id}`, await revisor())
    assert.notInclude(html, 'Exportar texto')
    assert.include(html, 'Baixar o áudio original')
  })
})

test.group('exportação depois da revisão de verdade (#23)', () => {
  async function send(
    client: ApiClient,
    user: User,
    message: Message,
    path: string,
    body: Record<string, unknown> = {}
  ) {
    const response = await client
      .post(`/mensagens/${message.id}${path}`)
      .loginAs(user)
      .withCsrfToken()
      .json(body)
    response.assertStatus(200)
    await message.refresh()
  }

  test('aprovada pelo editor, volta para revisão: o leitor exporta a aprovada, o revisor escolhe', async ({
    client,
    assert,
  }) => {
    const reviewer = await revisor()
    const reader = await leitor()
    const message = await makeMessage({ status: 'pronta', draft: ['Primeiro.', 'Segundo.'] })

    /* Antes de aprovar, o leitor não exporta nada. */
    await expectStatus(client, exportPath(message.id, 'txt'), reader, 404)

    await expectStatus(client, `/mensagens/${message.id}/revisao`, reviewer, 200)
    await message.refresh()
    await send(client, reviewer, message, '/versoes', { revisao: message.draftRevision })
    await send(client, reviewer, message, '/aprovar', { revisao: message.draftRevision, versao: 1 })
    assert.equal(message.status, 'aprovada')

    const approved = await pageText(client, exportPath(message.id, 'txt'), reader)
    assert.include(approved, 'Primeiro. Segundo.')
    /* Aprovada: rascunho e versão são o mesmo texto, então a ficha não oferece o rascunho. */
    const page = await pageText(client, `/mensagens/${message.id}`, reviewer)
    assert.include(page, 'Exportar texto')
    assert.notInclude(page, 'name="rascunho"')

    await send(client, reviewer, message, '/voltar-para-revisao')
    await send(client, reviewer, message, '/rascunho', {
      revisao: message.draftRevision,
      trechos: [{ posicao: 1, texto: 'Segundo corrigido.' }],
    })

    const forReader = await pageText(client, exportPath(message.id, 'txt'), reader)
    assert.include(forReader, 'Segundo.')
    assert.notInclude(forReader, 'corrigido')
    await expectStatus(client, exportPath(message.id, 'txt', '?rascunho=1'), reader, 404)

    const draft = await pageText(client, exportPath(message.id, 'txt', '?rascunho=1'), reviewer)
    assert.include(draft, 'Segundo corrigido.')
    const reopened = await pageText(client, `/mensagens/${message.id}`, reviewer)
    assert.include(reopened, '<option value="0">Versão aprovada</option>')
    assert.include(reopened, '<option value="1">Rascunho em revisão</option>')
  })
})
