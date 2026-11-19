import { test } from '@japa/runner'
import { whatsappDate } from '#domain/whatsapp_date'

test.group('whatsappDate', () => {
  test('extrai a data civil, com ou sem extensão', ({ assert }) => {
    assert.equal(whatsappDate('WhatsApp Audio 2026-11-11 at 20.00.54.ogg'), '2026-11-11')
    assert.equal(whatsappDate('WhatsApp Audio 2026-11-11 at 20.00.54'), '2026-11-11')
    assert.equal(whatsappDate('WhatsApp Audio 2024-02-29 at 00.00.00.opus'), '2024-02-29')
  })
  for (const filename of [
    '',
    'gravacao.ogg',
    '2026-11-11.mp3',
    'WhatsApp Audio 2026-02-29 at 20.00.54.ogg',
    'WhatsApp Audio 2026-13-11 at 20.00.54.ogg',
    '../WhatsApp Audio 2026-11-11 at 20.00.54.ogg',
  ]) {
    test(`não sugere data de ${JSON.stringify(filename)}`, ({ assert }) => {
      assert.isNull(whatsappDate(filename))
    })
  }
})
