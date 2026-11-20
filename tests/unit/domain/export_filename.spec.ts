import { test } from '@japa/runner'
import { exportDisposition, exportFilename } from '#domain/export_filename'

/* C25: nome `AAAA-MM-DD titulo.ext`, só letras, números, espaço, ponto e hífen. */

test.group('exportFilename', () => {
  test('data da reunião, título e extensão; acentos ficam no nome UTF-8', ({ assert }) => {
    assert.deepEqual(exportFilename('2026-11-11', 'A autoridade cristã', 'docx'), {
      ascii: '2026-11-11 A autoridade crista.docx',
      unicode: '2026-11-11 A autoridade cristã.docx',
    })
  })

  test('barra, ../ e aspas viram _, sem sobrar separador de caminho', ({ assert }) => {
    const { ascii, unicode } = exportFilename('2026-11-11', '../../etc/"passwd"', 'txt')
    assert.equal(ascii, '2026-11-11 .._.._etc__passwd_.txt')
    assert.equal(unicode, ascii)
    for (const name of [ascii, unicode]) {
      assert.notMatch(name, /[/\\"]/)
    }
  })

  test('pontuação, controle e caracteres de largura total viram _', ({ assert }) => {
    const { ascii, unicode } = exportFilename(
      '2026-11-11',
      'a;b\r\nc\u0000d＂e／f\\g:h*i?j<k>l|m',
      'srt'
    )
    assert.equal(unicode, '2026-11-11 a_b__c_d_e_f_g_h_i_j_k_l_m.srt')
    assert.equal(ascii, unicode)
  })

  test('título vazio vira "mensagem"; o rascunho se distingue no nome', ({ assert }) => {
    assert.equal(exportFilename('2026-11-11', '   ', 'txt').ascii, '2026-11-11 mensagem.txt')
    assert.equal(
      exportFilename('2026-11-11', 'Título', 'txt', { draft: true }).unicode,
      '2026-11-11 Título - rascunho.txt'
    )
  })

  test('título longo é cortado, e a extensão continua no fim', ({ assert }) => {
    const { ascii, unicode } = exportFilename('2026-11-11', 'é'.repeat(500), 'docx')
    assert.isAtMost([...unicode].length, 120)
    assert.isAtMost(ascii.length, 120)
    assert.isTrue(unicode.endsWith('.docx'))
    assert.isTrue(ascii.endsWith('.docx'))
  })

  test('título em escrita de vários bytes cabe em 255 bytes de UTF-8', ({ assert }) => {
    for (const char of ['語', '🙏']) {
      const { unicode } = exportFilename('2026-11-11', char.repeat(200), 'docx', { draft: true })
      assert.isAtMost(Buffer.byteLength(unicode), 255)
      assert.isTrue(unicode.endsWith(' - rascunho.docx'))
      assert.notInclude(unicode, '\uFFFD')
    }
  })
})

test.group('exportDisposition', () => {
  test('anexo, com o nome ASCII entre aspas e o UTF-8 em filename*', ({ assert }) => {
    assert.equal(
      exportDisposition('2026-11-11', 'São João', 'txt'),
      `attachment; filename="2026-11-11 Sao Joao.txt"; filename*=UTF-8''2026-11-11%20S%C3%A3o%20Jo%C3%A3o.txt`
    )
  })

  test('um título não injeta outro parâmetro no cabeçalho', ({ assert }) => {
    const header = exportDisposition('2026-11-11', `x"; filename*=UTF-8''evil.html; a="`, 'txt')
    assert.equal(header.match(/filename\*=/g)?.length, 1)
    assert.equal(header.match(/"/g)?.length, 2)
    assert.notMatch(header, /[\r\n]/)
  })
})
