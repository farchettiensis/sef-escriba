import { inflateRawSync } from 'node:zlib'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import { exportTxt } from '#services/exporters/txt'
import { exportSrt } from '#services/exporters/srt'
import { exportDocx } from '#services/exporters/docx'
import type { ExportInput } from '#services/exporters/input'

/* Tarefa 11 (#24), C25: TXT, SRT e DOCX gerados na hora, com título e data no cabeçalho. */

function input(overrides: Partial<ExportInput> = {}): ExportInput {
  return {
    title: 'A autoridade cristã',
    day: DateTime.fromISO('2026-11-11'),
    draft: false,
    timestamps: false,
    segments: [
      { position: 0, startMs: 0, endMs: 40_000, text: 'Boa noite, meu irmão.', confidence: null },
      {
        position: 1,
        startMs: 41_000,
        endMs: 78_000,
        text: 'Que a paz permaneça.',
        confidence: 0.9,
      },
    ],
    ...overrides,
  }
}

/**
 * As entradas de um zip, pelo diretório central: o bastante para conferir
 * que o DOCX é um zip inteiro, sem dependência só para o teste.
 */
function unzip(buffer: Buffer): Map<string, Buffer> {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (end < 0) throw new Error('sem o fim do diretório central')
  const count = buffer.readUInt16LE(end + 10)
  let offset = buffer.readUInt32LE(end + 16)
  const entries = new Map<string, Buffer>()
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('diretório central quebrado')
    const method = buffer.readUInt16LE(offset + 10)
    const compressed = buffer.readUInt32LE(offset + 20)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const local = buffer.readUInt32LE(offset + 42)
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength)
    if (buffer.readUInt32LE(local) !== 0x04034b50) throw new Error(`cabeçalho local de ${name}`)
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28)
    const data = buffer.subarray(start, start + compressed)
    entries.set(name, method === 8 ? inflateRawSync(data) : Buffer.from(data))
    offset += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

test.group('exportação TXT', () => {
  test('cabeçalho com título e data da reunião, depois o texto como na leitura', ({ assert }) => {
    assert.equal(
      exportTxt(input()),
      [
        'A autoridade cristã',
        'Quarta, 11 de novembro de 2026',
        '',
        'Boa noite, meu irmão. Que a paz permaneça.',
        '',
      ].join('\r\n')
    )
  })

  test('com marcação de tempo, só o primeiro trecho do parágrafo dá o tempo', ({ assert }) => {
    const text = exportTxt(input({ timestamps: true }))
    assert.include(text, '[0:00] Boa noite, meu irmão. Que a paz permaneça.')
    assert.notInclude(text, '[0:41]')
  })

  test('o rascunho diz que é rascunho no cabeçalho', ({ assert }) => {
    const text = exportTxt(input({ draft: true }))
    assert.match(text, /^A autoridade cristã\r\nQuarta, 11 de novembro de 2026\r\nRascunho/)
    assert.notInclude(exportTxt(input()), 'Rascunho')
  })
})

test.group('exportação SRT', () => {
  test('é a legenda dos trechos, sempre com os tempos', ({ assert }) => {
    const srt = exportSrt(input({ timestamps: false }))
    assert.match(srt, /^1\r\n00:00:00,000 --> 00:00:40,000\r\nBoa noite, meu irmão\.\r\n\r\n2\r\n/)
    assert.include(srt, '00:00:41,000 --> 00:01:18,000')
  })
})

test.group('exportação DOCX', () => {
  test('é um zip válido com word/document.xml, título, data e texto', async ({ assert }) => {
    const buffer = await exportDocx(input())
    assert.equal(buffer.subarray(0, 4).toString('latin1'), 'PK\u0003\u0004')
    const entries = unzip(buffer)
    assert.isTrue(entries.has('[Content_Types].xml'))
    const xml = entries.get('word/document.xml')?.toString('utf8')
    assert.isDefined(xml)
    assert.include(xml, 'A autoridade cristã')
    assert.include(xml, 'Quarta, 11 de novembro de 2026')
    assert.include(xml, 'Boa noite, meu irmão.')
    assert.include(xml, 'Que a paz permaneça.')
    assert.notInclude(xml, '0:41')
  })

  test('com marcação de tempo e rascunho', async ({ assert }) => {
    const xml = unzip(await exportDocx(input({ timestamps: true, draft: true })))
      .get('word/document.xml')!
      .toString('utf8')
    assert.include(xml, '0:00')
    assert.notInclude(xml, '0:41')
    assert.include(xml, 'Boa noite, meu irmão. Que a paz permaneça.')
    assert.include(xml, 'Rascunho')
  })

  test('texto com marcação XML sai escapado, e o documento continua inteiro', async ({
    assert,
  }) => {
    const xml = unzip(
      await exportDocx(
        input({ title: '<w:p>&', segments: [{ ...input().segments[0], text: '</w:t>' }] })
      )
    )
      .get('word/document.xml')!
      .toString('utf8')
    assert.include(xml, '&lt;w:p&gt;&amp;')
    assert.include(xml, '&lt;/w:t&gt;')
  })

  test('caractere de controle não entra no XML, e o documento continua válido', async ({
    assert,
  }) => {
    const xml = unzip(
      await exportDocx(
        input({
          title: 'Tí\u0007tulo',
          segments: [{ ...input().segments[0], text: 'a\u0000b\u001Fc' }],
        })
      )
    )
      .get('word/document.xml')!
      .toString('utf8')
    // eslint-disable-next-line no-control-regex
    assert.notMatch(xml, /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/)
    assert.include(xml, 'Título')
    assert.include(xml, 'abc')
  })
})

test('TXT e DOCX respeitam a pausa entre parágrafos e a ordem dos trechos', async ({ assert }) => {
  const first =
    'Hoje vamos ouvir com calma cada uma das palavras que nos ajudam a entender a mensagem que recebemos nesta noite.'
  const segments = [
    { position: 3, startMs: 28_000, endMs: 31_000, text: 'com alegria.', confidence: null },
    { position: 1, startMs: 21_000, endMs: 22_000, text: '  ', confidence: null },
    { position: 0, startMs: 0, endMs: 20_000, text: first, confidence: null },
    { position: 2, startMs: 25_000, endMs: 28_000, text: 'Sigamos\njuntos', confidence: null },
  ]
  const data = input({ timestamps: true, segments })
  const text = exportTxt(data)
  assert.include(text, `[0:00] ${first}\r\n\r\n[0:25] Sigamos juntos com alegria.`)
  const xml = unzip(await exportDocx(data))
    .get('word/document.xml')!
    .toString('utf8')
  assert.include(xml, 'Sigamos juntos com alegria.')
  assert.include(xml, '0:25')
  assert.notInclude(xml, '0:28')
  assert.notInclude(xml, '0:21')
  assert.deepEqual(
    segments.map((s) => s.position),
    [3, 1, 0, 2]
  )
})

test('trechos sem texto não geram parágrafo nem tempo', async ({ assert }) => {
  const data = input({
    timestamps: true,
    segments: [{ ...input().segments[1], text: '  \n ' }],
  })
  assert.notInclude(exportTxt(data), '[0:41]')
  const xml = unzip(await exportDocx(data))
    .get('word/document.xml')!
    .toString('utf8')
  assert.notInclude(xml, '0:41')
})
