import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import { clock, longDate, minutes, since } from '#services/format'

test.group('formatos das telas', () => {
  test('data da reunião por extenso', ({ assert }) => {
    assert.equal(longDate(DateTime.fromISO('2026-11-11')), 'Quarta, 11 de novembro de 2026')
    assert.equal(longDate(DateTime.fromISO('2026-11-01')), 'Domingo, 1 de novembro de 2026')
  })

  test('duração em minutos', ({ assert }) => {
    assert.equal(minutes(18 * 60_000 + 7_000), '18 min')
    assert.equal(minutes(10_000), '1 min')
    assert.equal(minutes(107 * 60_000), '1 h 47 min')
    assert.equal(minutes(60 * 60_000), '1 h')
    assert.equal(minutes(null), '')
  })

  test('marcação de tempo', ({ assert }) => {
    assert.equal(clock(0), '0:00')
    assert.equal(clock(41_000), '0:41')
    assert.equal(clock(629_900), '10:29')
    assert.equal(clock(3_725_000), '1:02:05')
  })
  test('"desde": só a hora se foi hoje; com a data se foi antes', ({ assert }) => {
    const now = DateTime.now().setZone('America/Sao_Paulo').set({ hour: 12, minute: 5 })
    assert.equal(since(now), '12:05')
    assert.equal(
      since(now.minus({ days: 3 })),
      now.minus({ days: 3 }).toFormat('dd/MM/yyyy, 12:05')
    )
  })
})
