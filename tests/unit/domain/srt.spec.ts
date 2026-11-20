import { test } from '@japa/runner'
import { srtTime, toSrt } from '#domain/srt'

/* Tarefa 11 (#24): legenda SRT com os tempos de cada trecho. */

const segment = (startMs: number, endMs: number, text: string, position = 0) => ({
  position,
  startMs,
  endMs,
  text,
  confidence: null,
})

test.group('srtTime', () => {
  test('horas, minutos, segundos e milissegundos com vírgula', ({ assert }) => {
    assert.equal(srtTime(0), '00:00:00,000')
    assert.equal(srtTime(41_007), '00:00:41,007')
    assert.equal(srtTime(629_250), '00:10:29,250')
    assert.equal(srtTime(3_725_009), '01:02:05,009')
    assert.equal(srtTime(100 * 3_600_000), '100:00:00,000')
  })

  test('negativo ou fracionado não quebra o tempo', ({ assert }) => {
    assert.equal(srtTime(-5), '00:00:00,000')
    assert.equal(srtTime(1_500.7), '00:00:01,500')
  })
})

test.group('toSrt', () => {
  test('numera os trechos a partir de 1, com início e fim de cada um', ({ assert }) => {
    const srt = toSrt([
      segment(0, 40_500, 'Boa noite, meu irmão.', 0),
      segment(41_000, 78_000, 'Que a paz do Mestre permaneça.', 1),
    ])
    assert.equal(
      srt,
      [
        '1',
        '00:00:00,000 --> 00:00:40,500',
        'Boa noite, meu irmão.',
        '',
        '2',
        '00:00:41,000 --> 00:01:18,000',
        'Que a paz do Mestre permaneça.',
        '',
      ].join('\r\n')
    )
  })

  test('segue a ordem dos trechos, não a do array', ({ assert }) => {
    const srt = toSrt([segment(10_000, 12_000, 'Segundo.', 1), segment(0, 9_000, 'Primeiro.', 0)])
    assert.isBelow(srt.indexOf('Primeiro.'), srt.indexOf('Segundo.'))
    assert.match(srt, /^1\r\n00:00:00,000 --> 00:00:09,000\r\nPrimeiro\./)
  })

  test('linha em branco no texto não parte a legenda em duas', ({ assert }) => {
    const srt = toSrt([segment(0, 1_000, 'Uma linha.\n\n\r\nOutra linha.  ')])
    assert.equal(srt, '1\r\n00:00:00,000 --> 00:00:01,000\r\nUma linha.\r\nOutra linha.\r\n')
  })

  test('fim antes do início vira o próprio início', ({ assert }) => {
    assert.include(toSrt([segment(5_000, 4_000, 'x')]), '00:00:05,000 --> 00:00:05,000')
  })

  test('trecho vazio fica de fora, e a numeração continua seguida', ({ assert }) => {
    const srt = toSrt([segment(0, 1_000, '  ', 0), segment(1_000, 2_000, 'Texto.', 1)])
    assert.equal(srt, '1\r\n00:00:01,000 --> 00:00:02,000\r\nTexto.\r\n')
  })
})
