import { randomUUID } from 'node:crypto'
import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import type User from '#models/user'
import { DateTime } from 'luxon'
import { REJECTIONS } from '#services/ffmpeg'
import { GAVE_UP } from '#jobs/transcribe'
import { RETRIES_PER_DAY } from '#services/retry'
import { today } from '#services/uploads'
import { captureLogs, makeAdmin, makeMessage, makeUser } from '#tests/helpers'

/* Leitura (#22): o texto por papel (C13), o áudio por URL de 1 h (C17), tudo escapado (C20). */

async function pageText(client: ApiClient, path: string, user: User) {
  const response = await client.get(path).loginAs(user)
  return response.text()
}

const revisor = () => makeUser({ email: 'revisor@example.com', role: 'revisor', googleId: 'g-r' })
const leitor = () => makeUser({ email: 'leitor@example.com', role: 'leitor', googleId: 'g-l' })
const SIGNED = /signature=|X-Amz-Signature/

test.group('leitura: quem vê o quê (C13)', () => {
  test('leitor recebe 404 em rascunho: na página, na situação e na URL do áudio', async ({
    client,
  }) => {
    const user = await leitor()
    for (const status of ['enviada', 'processando', 'pronta', 'falhou'] as const) {
      const draft = await makeMessage({ status, draft: ['Rascunho.'] })
      for (const path of ['', '/situacao', '/audio']) {
        const response = await client.get(`/mensagens/${draft.id}${path}`).loginAs(user)
        response.assertStatus(404)
      }
    }
  })

  test('envio não confirmado ainda não é mensagem: 404 para todos', async ({ client }) => {
    const uploading = await makeMessage({ status: 'enviando', converted: false })
    for (const user of [await revisor(), await makeAdmin()]) {
      for (const path of ['', '/situacao', '/audio']) {
        const response = await client.get(`/mensagens/${uploading.id}${path}`).loginAs(user)
        response.assertStatus(404)
      }
    }
  })

  test('ninguém vê mensagem excluída, inexistente ou com id que não é UUID', async ({ client }) => {
    const deleted = await makeMessage({ deleted: true, draft: ['x'] })
    for (const user of [await revisor(), await makeAdmin()]) {
      for (const id of [deleted.id, randomUUID(), 'nao-e-uuid']) {
        for (const path of ['', '/situacao', '/audio']) {
          const response = await client.get(`/mensagens/${id}${path}`).loginAs(user)
          response.assertStatus(404)
        }
      }
    }
  })

  test('leitor lê a versão aprovada de uma mensagem que voltou para revisão, nunca o rascunho', async ({
    client,
    assert,
  }) => {
    const message = await makeMessage({
      status: 'em_revisao',
      approved: ['Texto aprovado pela revisão.'],
      draft: ['Rascunho que ainda está sendo corrigido.'],
    })

    const user = await leitor()
    const response = await client.get(`/mensagens/${message.id}`).loginAs(user)
    response.assertStatus(200)
    assert.include(response.text(), 'Texto aprovado pela revisão.')
    assert.notInclude(response.text(), 'Rascunho que ainda')
    assert.notInclude(response.text(), 'Em revisão')
    assert.include(response.text(), 'Aprovada')

    const status = await client.get(`/mensagens/${message.id}/situacao`).loginAs(user)
    status.assertStatus(200)
    status.assertBodyContains({ status: 'aprovada', podeEditar: false })
  })

  test('a leitura oferece edição, renomeação e lixeira só a revisor e admin', async ({
    client,
    assert,
  }) => {
    const message = await makeMessage({
      status: 'em_revisao',
      title: 'Mensagem sobre o trabalho',
      approved: ['Texto aprovado.'],
      draft: ['Rascunho.'],
    })
    const path = `/mensagens/${message.id}`
    const readerPage = await pageText(client, path, await leitor())
    for (const action of ['revisao', 'renomear', 'excluir']) {
      assert.notInclude(readerPage, `${path}/${action}"`)
    }
    for (const user of [await revisor(), await makeAdmin()]) {
      const html = await pageText(client, path, user)
      assert.include(html, `href="${path}/revisao">Editar transcrição</a>`)
      assert.include(html, `href="${path}/renomear">Renomear</a>`)
      assert.include(html, `action="${path}/excluir" data-confirmacao`)
      assert.include(html, 'Um administrador pode restaurá-la pela Lixeira.')
    }
  })

  test('revisor lê o rascunho atual', async ({ client, assert }) => {
    const message = await makeMessage({
      status: 'em_revisao',
      approved: ['Texto aprovado pela revisão.'],
      draft: ['Rascunho que ainda está sendo corrigido.'],
    })
    const response = await client.get(`/mensagens/${message.id}`).loginAs(await revisor())
    response.assertStatus(200)
    assert.include(response.text(), 'Rascunho que ainda está sendo corrigido.')
    assert.notInclude(response.text(), 'Texto aprovado pela revisão.')
    assert.include(response.text(), 'Em revisão')
  })

  test('cada segmento leva o ponto de início para o player', async ({ client, assert }) => {
    const message = await makeMessage({ draft: ['Primeiro.', 'Segundo.', 'Terceiro.'] })
    const html = await pageText(client, `/mensagens/${message.id}`, await revisor())
    assert.include(html, 'data-inicio="0"')
    assert.include(html, 'data-inicio="10000"')
    assert.include(html, 'data-inicio="20000"')
    assert.include(html, 'class="trecho" data-posicao="2" data-inicio="20000">Terceiro.</span>')
    assert.include(html, '/js/player.js')
  })

  test('os segmentos viram parágrafos sem perder posição, tempo nem texto (#68)', async ({
    client,
    assert,
  }) => {
    /* 25 palavras por segmento, 1 s de pausa: o parágrafo fecha no fim de frase depois de 90 palavras. */
    const sentence = (n: number) => `Frase ${n} ` + 'palavra '.repeat(22) + 'fim.'
    const texts = [0, 1, 2, 3, 4, 5].map(sentence)
    const message = await makeMessage({ draft: texts })
    const html = await pageText(client, `/mensagens/${message.id}`, await revisor())
    assert.equal(html.match(/class="paragrafo"/g)?.length, 2)
    assert.equal(html.match(/class="trecho"/g)?.length, 6)
    texts.forEach((text, position) => {
      assert.include(
        html,
        `data-posicao="${position}" data-inicio="${position * 10_000}">${text}</span>`
      )
    })
    /* Cada parágrafo mostra o tempo do seu primeiro trecho. */
    assert.match(html, /<span class="tempo">0:00<\/span>/)
    assert.match(html, /<span class="tempo">0:40<\/span>/)
    assert.include(html, `data-tela="leitura" data-mensagem="${message.id}"`)
    assert.include(html, '/js/continuidade.js')
  })

  test('com áudio, a escuta por trecho e a dica; sem áudio, texto corrido sem alvo', async ({
    client,
    assert,
  }) => {
    const user = await revisor()
    const audio = await makeMessage({ draft: ['Com áudio.'] })
    const withAudio = await pageText(client, `/mensagens/${audio.id}`, user)
    assert.include(withAudio, 'data-dica-ouvir')
    assert.include(withAudio, 'Toque num trecho para ouvir a partir dele.')
    assert.include(withAudio, 'data-player')
    assert.include(withAudio, 'data-duracao="1080000"')

    const silent = await makeMessage({ draft: ['Sem áudio.'], converted: false })
    const withoutAudio = await pageText(client, `/mensagens/${silent.id}`, user)
    assert.include(withoutAudio, 'Sem áudio.')
    assert.notInclude(withoutAudio, 'data-dica-ouvir')
    assert.notInclude(withoutAudio, 'Toque num trecho')
    assert.notInclude(withoutAudio, 'data-player')
  })

  test('texto e título com <script> aparecem escapados (C20)', async ({ client, assert }) => {
    const message = await makeMessage({
      title: '<script>alert("t")</script>',
      draft: ['<script>alert("segmento")</script> e <b>negrito</b>'],
    })
    const html = await pageText(client, `/mensagens/${message.id}`, await revisor())
    assert.notInclude(html, '<script>alert')
    assert.notInclude(html, '<b>negrito</b>')
    assert.include(html, '&lt;script&gt;alert(&quot;segmento&quot;)&lt;/script&gt;')
    assert.include(html, '&lt;script&gt;alert(&quot;t&quot;)&lt;/script&gt;')
  })
})

test.group('leitura: o áudio (C17)', () => {
  test('URL de 1 hora do convertido, pedida depois da visibilidade, sem cache', async ({
    client,
    assert,
  }) => {
    const message = await makeMessage({ status: 'aprovada', approved: ['Texto.'] })
    const response = await client.get(`/mensagens/${message.id}/audio`).loginAs(await leitor())
    response.assertStatus(200)
    response.assertHeader('cache-control', 'no-store')
    const { url, validoPor } = response.body()
    assert.equal(validoPor, 3600)
    assert.match(url, new RegExp(`^/arquivos/local/mensagens/${message.id}/convertido\\.ogg\\?`))
    assert.match(url, SIGNED)
  })

  test('sem convertido ainda, não há áudio para tocar', async ({ client }) => {
    const message = await makeMessage({ status: 'enviada', converted: false })
    const response = await client.get(`/mensagens/${message.id}/audio`).loginAs(await revisor())
    response.assertStatus(404)
  })

  test('a URL assinada não vai no HTML nem para o log', async ({ client, assert }) => {
    const message = await makeMessage({ status: 'aprovada', approved: ['Texto.'] })
    const user = await leitor()
    let html = ''
    let url = ''
    const logs = await captureLogs(async () => {
      html = await pageText(client, `/mensagens/${message.id}`, user)
      const audio = await client.get(`/mensagens/${message.id}/audio`).loginAs(user)
      url = audio.body().url
    })
    assert.match(url, SIGNED)
    assert.notMatch(html, SIGNED)
    assert.include(html, `data-audio="/mensagens/${message.id}/audio"`)
    assert.include(logs, 'marcador de captura')
    assert.notMatch(logs, SIGNED)
    assert.notInclude(logs, url)
  })

  test('player só quando há convertido', async ({ client, assert }) => {
    const user = await revisor()
    const withAudio = await makeMessage({ status: 'processando' })
    const without = await makeMessage({ status: 'enviada', converted: false })
    assert.include(await pageText(client, `/mensagens/${withAudio.id}`, user), 'data-audio=')
    assert.notInclude(await pageText(client, `/mensagens/${without.id}`, user), 'data-audio=')
  })

  test('a onda do player é só enfeite, escondida do leitor de tela (#12)', async ({
    client,
    assert,
  }) => {
    const message = await makeMessage({ status: 'processando' })
    const html = await pageText(client, `/mensagens/${message.id}`, await revisor())
    const onda = html.match(/<span\b[^>]*\bonda-sinal\b[^>]*>([\s\S]*?)<\/span>/)
    assert.exists(onda)
    assert.match(onda![0], /^<span\b[^>]*\baria-hidden="true"/)
    assert.lengthOf(onda![1].match(/<i><\/i>/g) ?? [], 5)
  })
})

test.group('leitura: processando e falhou', () => {
  test('processando mostra as etapas e pede a situação a cada 5 s', async ({ client, assert }) => {
    const message = await makeMessage({ status: 'processando', converted: true })
    const html = await pageText(client, `/mensagens/${message.id}`, await revisor())
    assert.include(html, 'Transcrevendo o áudio')
    assert.include(html, `data-situacao="/mensagens/${message.id}/situacao"`)
  })

  test('a situação informa se dá para editar ou tentar de novo', async ({ client }) => {
    const user = await revisor()
    const working = await makeMessage({ status: 'processando' })
    const pending = await client.get(`/mensagens/${working.id}/situacao`).loginAs(user)
    pending.assertBody({
      status: 'processando',
      rotulo: 'Transcrevendo',
      podeTentarDeNovo: false,
      podeEditar: false,
    })

    const ready = await makeMessage({ status: 'pronta' })
    const readyResponse = await client.get(`/mensagens/${ready.id}/situacao`).loginAs(user)
    readyResponse.assertBodyContains({ status: 'pronta', podeEditar: true })

    const failed = await makeMessage({ status: 'falhou', failureReason: GAVE_UP })
    const response = await client.get(`/mensagens/${failed.id}/situacao`).loginAs(user)
    response.assertHeader('cache-control', 'no-store')
    response.assertBody({
      status: 'falhou',
      rotulo: 'Falhou',
      podeTentarDeNovo: true,
      podeEditar: false,
    })
  })

  test('falhou e adianta: o motivo, as tentativas do dia e o botão', async ({ client }) => {
    const message = await makeMessage({
      status: 'falhou',
      failureReason: GAVE_UP,
      attemptsToday: 1,
      attemptsOn: DateTime.fromISO(today()),
    })
    const response = await client.get(`/mensagens/${message.id}`).loginAs(await revisor())
    response.assertTextIncludes('Não foi possível transcrever.')
    response.assertTextIncludes(GAVE_UP)
    response.assertTextIncludes(`Tentativas hoje: 1 de ${RETRIES_PER_DAY}.`)
    response.assertTextIncludes(`data-tentar="/mensagens/${message.id}/tentar-de-novo"`)
  })

  test('falhou por causa do arquivo: sem botão, com o caminho de enviar outro', async ({
    client,
    assert,
  }) => {
    const message = await makeMessage({ status: 'falhou', failureReason: REJECTIONS.tooLong })
    const html = await pageText(client, `/mensagens/${message.id}`, await revisor())
    assert.include(html, 'Este áudio não pode ser transcrito.')
    assert.include(html, REJECTIONS.tooLong)
    assert.include(html, 'Enviar outro arquivo')
    assert.notInclude(html, 'tentar-de-novo')
  })

  test('cinco tentativas no dia: o botão some e a página diz para voltar amanhã', async ({
    client,
    assert,
  }) => {
    const message = await makeMessage({
      status: 'falhou',
      failureReason: GAVE_UP,
      attemptsToday: RETRIES_PER_DAY,
      attemptsOn: DateTime.fromISO(today()),
    })
    const html = await pageText(client, `/mensagens/${message.id}`, await revisor())
    assert.include(html, `Já tentamos ${RETRIES_PER_DAY} vezes hoje. Tente de novo amanhã.`)
    assert.notInclude(html, 'tentar-de-novo')
  })
})
