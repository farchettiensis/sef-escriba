import { test } from '@japa/runner'
import {
  AUDIO_FORMATS,
  audioExtension,
  contentTypeOfKey,
  downloadDisposition,
  isMessageKey,
  originalKey,
} from '#domain/audio_formats'

const ID = '0b9e7c1e-3f0a-4c8e-9a51-6d2f4b7e8a10'

test.group('audioExtension', () => {
  test('aceita as extensões da lista, sem diferença de caixa', ({ assert }) => {
    assert.equal(audioExtension('WhatsApp Audio 2024-03-09 at 20.15.31.OPUS'), 'opus')
    assert.equal(audioExtension('reuniao.m4a'), 'm4a')
  })

  test('recusa extensão fora da lista, nome sem extensão e nome que só é extensão', ({
    assert,
  }) => {
    assert.isNull(audioExtension('mensagem.exe'))
    assert.isNull(audioExtension('mensagem'))
    assert.isNull(audioExtension('mensagem.mp3.html'))
    assert.isNull(audioExtension('.mp3'))
    assert.isNull(audioExtension('mensagem.constructor'))
  })
})

test.group('originalKey', () => {
  test('monta a chave pelo id e pela extensão, nunca pelo nome', ({ assert }) => {
    assert.equal(originalKey(ID, 'mp3'), `mensagens/${ID}/original.mp3`)
  })

  test('recusa id que não é UUID', ({ assert }) => {
    assert.throws(() => originalKey('../../etc', 'mp3'))
  })
})

test.group('isMessageKey', () => {
  test('aceita só mensagens/<uuid>/<nome>.<extensão da lista>', ({ assert }) => {
    assert.isTrue(isMessageKey(`mensagens/${ID}/original.mp3`))
    assert.isTrue(isMessageKey(`mensagens/${ID}/convertido.ogg`))
  })

  test('recusa caminho fora de mensagens/, com .., ou com extensão fora da lista', ({ assert }) => {
    for (const key of [
      `outros/${ID}/original.mp3`,
      `mensagens/${ID}/../original.mp3`,
      `mensagens/../${ID}/original.mp3`,
      `mensagens/${ID}/original.html`,
      `mensagens/${ID}/sub/original.mp3`,
      `mensagens/nao-e-uuid/original.mp3`,
      `/mensagens/${ID}/original.mp3`,
      `mensagens/${ID}/.original.mp3`,
    ]) {
      assert.isFalse(isMessageKey(key), key)
    }
  })
})

test.group('contentTypeOfKey', () => {
  test('o tipo vem da tabela do servidor, pela extensão da chave', ({ assert }) => {
    assert.equal(contentTypeOfKey(`mensagens/${ID}/original.mp3`), 'audio/mpeg')
    assert.equal(contentTypeOfKey(`mensagens/${ID}/convertido.ogg`), AUDIO_FORMATS.ogg)
  })

  test('chave inválida é erro', ({ assert }) => {
    assert.throws(() => contentTypeOfKey('mensagens/x/original.mp3'))
  })
})

test.group('downloadDisposition', () => {
  test('attachment com nome ASCII e nome UTF-8', ({ assert }) => {
    assert.equal(
      downloadDisposition('Mensagem de São João.mp3', 'mp3'),
      `attachment; filename="Mensagem de Sao Joao.mp3"; filename*=UTF-8''Mensagem%20de%20S%C3%A3o%20Jo%C3%A3o.mp3`
    )
  })

  test('remove aspas, barras, ponto e vírgula e caracteres de controle', ({ assert }) => {
    const header = downloadDisposition('a"b\\c/d;e\r\nf.mp3', 'mp3')
    assert.equal(
      header,
      `attachment; filename="a_b_c_d_e__f.mp3"; filename*=UTF-8''a_b_c_d_e__f.mp3`
    )
  })

  test('caracteres de largura total não voltam como aspas ou barras', ({ assert }) => {
    const header = downloadDisposition(`a\uff02; filename*=UTF-8''evil.html; b\uff02.mp3`, 'mp3')
    const parts = /^attachment; filename="([^"]*)"; filename\*=UTF-8''(\S+)$/.exec(header)
    assert.isNotNull(parts, header)
    assert.notInclude(parts![1], ';')
    assert.isTrue(parts![1].endsWith('.mp3'))
  })

  test('a extensão é sempre a da chave', ({ assert }) => {
    assert.match(downloadDisposition('pagina.html', 'mp3'), /filename="pagina\.html\.mp3"/)
    assert.match(downloadDisposition('audio.MP3', 'mp3'), /filename="audio\.MP3"/)
  })

  test('nome vazio ou só de símbolos vira "mensagem"', ({ assert }) => {
    assert.match(downloadDisposition('', 'ogg'), /filename="mensagem\.ogg"/)
    assert.match(downloadDisposition('   ', 'ogg'), /filename="mensagem\.ogg"/)
  })

  test('nome longo é cortado, mantendo a extensão', ({ assert }) => {
    const header = downloadDisposition(`${'a'.repeat(500)}.mp3`, 'mp3')
    const ascii = /filename="([^"]+)"/.exec(header)![1]
    assert.isAtMost(ascii.length, 120)
    assert.isTrue(ascii.endsWith('.mp3'))
  })

  test('nome em escrita de vários bytes cabe em 255 bytes de UTF-8', ({ assert }) => {
    const header = downloadDisposition(`${'語'.repeat(119)}.mp3`, 'mp3')
    const unicode = decodeURIComponent(/filename\*=UTF-8''(.+)$/.exec(header)![1])
    assert.isAtMost(Buffer.byteLength(unicode), 255)
    assert.isTrue(unicode.endsWith('.mp3'))
  })
})
