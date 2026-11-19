import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import { MAX_AUDIO_BYTES } from '#domain/audio_formats'
import { ZONE, checkUpload, titleFromFilename, uploadsEnabled } from '#services/uploads'

test.group('checkUpload (C15)', () => {
  const ok = { filename: 'a.OPUS', size: 1, heldOn: '2024-03-09' }

  test('aceita extensão da lista, em qualquer caixa, até 100 MB', ({ assert }) => {
    assert.deepEqual(checkUpload(ok), { ok: true, extension: 'opus' })
    assert.isTrue(checkUpload({ ...ok, size: MAX_AUDIO_BYTES }).ok)
  })

  test('recusa formato, tamanho e data', ({ assert }) => {
    const tomorrow = DateTime.now().setZone(ZONE).plus({ days: 1 }).toISODate()!
    const cases: [Partial<typeof ok>, string][] = [
      [{ filename: 'a.pdf' }, 'formato'],
      [{ filename: '.mp3' }, 'formato'],
      [{ filename: 'mp3' }, 'formato'],
      [{ size: 0 }, 'tamanho'],
      [{ size: 1.5 }, 'tamanho'],
      [{ size: MAX_AUDIO_BYTES + 1 }, 'tamanho'],
      [{ heldOn: tomorrow }, 'data'],
      [{ heldOn: '2024-13-01' }, 'data'],
      [{ heldOn: '1999-12-31' }, 'data'],
    ]
    for (const [overrides, reason] of cases) {
      assert.deepEqual(checkUpload({ ...ok, ...overrides }), { ok: false, reason } as never)
    }
  })

  test('hoje, em São Paulo, é aceito', ({ assert }) => {
    const heldOn = DateTime.now().setZone(ZONE).toISODate()!
    assert.isTrue(checkUpload({ ...ok, heldOn }).ok)
  })
})

test.group('titleFromFilename', () => {
  test('tira a extensão e limita o tamanho', ({ assert }) => {
    assert.equal(
      titleFromFilename('WhatsApp Audio 2024-03-09 at 20.15.31.opus'),
      'WhatsApp Audio 2024-03-09 at 20.15.31'
    )
    assert.equal(titleFromFilename('  reunião.mp3'), 'reunião')
    assert.equal(titleFromFilename('.mp3'), '.mp3')
    assert.equal(titleFromFilename('   .mp3'), 'Mensagem')
    assert.lengthOf([...titleFromFilename(`${'é'.repeat(300)}.mp3`)], 120)
  })
})

test.group('uploadsEnabled (C15, ADR 0010)', () => {
  test('desligado só em produção com o disco local', ({ assert }) => {
    assert.isFalse(uploadsEnabled({ disk: 'fs', nodeEnv: 'production' }))
    assert.isTrue(uploadsEnabled({ disk: 's3', nodeEnv: 'production' }))
    assert.isTrue(uploadsEnabled({ disk: 'fs', nodeEnv: 'development' }))
    assert.isTrue(uploadsEnabled({ disk: 'fs', nodeEnv: 'test' }))
  })
})
