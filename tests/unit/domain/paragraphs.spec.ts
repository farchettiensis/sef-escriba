import { test } from '@japa/runner'
import { HARD_WORDS, LONG_PAUSE_MS, PAUSE_MS, paragraphs } from '#domain/paragraphs'

/* #68: a leitura junta os segmentos em parágrafos sem mudar nenhum deles. */

type Piece = { position: number; startMs: number; endMs: number; text: string }

/** Segmentos em sequência: cada um dura 2 s; `gaps[i]` é a pausa antes do segmento i. */
function timeline(texts: string[], gaps: Record<number, number> = {}): Piece[] {
  let cursor = 0
  return texts.map((text, position) => {
    cursor += gaps[position] ?? 300
    const startMs = cursor
    cursor += 2000
    return { position, startMs, endMs: cursor, text }
  })
}

const words = (count: number, end = '.') =>
  Array.from({ length: count }, (_, i) => `palavra${i}`).join(' ') + end

const texts = (groups: Piece[][]) => groups.map((group) => group.map((one) => one.text))

test.group('paragraphs', () => {
  test('nenhum segmento, nenhum parágrafo', ({ assert }) => {
    assert.deepEqual(paragraphs([]), [])
  })

  test('preserva os mesmos objetos, na mesma ordem, sem mudar texto nem tempos', ({ assert }) => {
    const segments = timeline(
      [words(25), 'Outra frase que segue.', words(30), 'e continua em minúscula', words(12)],
      { 1: PAUSE_MS, 2: LONG_PAUSE_MS + 500, 3: LONG_PAUSE_MS + 500 }
    )
    const copy = structuredClone(segments)
    const groups = paragraphs(segments)
    assert.isAbove(groups.length, 1)
    assert.deepEqual(groups.flat(), segments)
    groups.flat().forEach((one, i) => assert.strictEqual(one, segments[i]))
    assert.deepEqual(segments, copy)
  })

  test('fim de frase com pausa longa abre parágrafo quando o anterior já tem corpo', ({
    assert,
  }) => {
    const segments = timeline([words(25), 'Nova ideia depois da pausa.'], { 1: PAUSE_MS })
    assert.deepEqual(texts(paragraphs(segments)), [[words(25)], ['Nova ideia depois da pausa.']])
  })

  test('pausa curta, ou parágrafo ainda curto, não quebra', ({ assert }) => {
    const short = timeline([words(25), 'Segue junto.'], { 1: PAUSE_MS - 1 })
    assert.lengthOf(paragraphs(short), 1)
    const thin = timeline(['Boa noite, meus irmãos.', 'Que a paz esteja convosco.'], { 1: 2400 })
    assert.lengthOf(paragraphs(thin), 1)
  })

  test('frase que atravessa segmentos curtos fica num parágrafo só, mesmo com pausa', ({
    assert,
  }) => {
    const segments = timeline(
      [words(30), 'Venho', 'esta noite', 'falar de uma coisa simples,', 'tão simples que passa.'],
      { 1: PAUSE_MS, 2: 1000, 3: PAUSE_MS, 4: PAUSE_MS }
    )
    const groups = texts(paragraphs(segments))
    assert.deepEqual(groups[groups.length - 1], [
      'Venho',
      'esta noite',
      'falar de uma coisa simples,',
      'tão simples que passa.',
    ])
  })

  test('segmento em minúscula continua o anterior, mesmo depois de ponto e pausa', ({ assert }) => {
    const segments = timeline([words(30), 'e prossegue a mesma ideia.'], { 1: PAUSE_MS * 2 })
    assert.lengthOf(paragraphs(segments), 1)
  })

  test('sem ponto final, só uma pausa bem longa num parágrafo já longo quebra', ({ assert }) => {
    const forgotten = timeline([words(45, ''), 'Depois do silêncio.'], { 1: LONG_PAUSE_MS })
    assert.lengthOf(paragraphs(forgotten), 2)
    const mid = timeline([words(45, ','), 'Depois da vírgula.'], { 1: LONG_PAUSE_MS - 1 })
    assert.lengthOf(paragraphs(mid), 1)
  })

  test('parágrafo longo quebra no primeiro fim de frase, mesmo sem pausa', ({ assert }) => {
    const segments = timeline([words(50, ','), words(45), 'Seguinte.'])
    assert.deepEqual(texts(paragraphs(segments)), [[words(50, ','), words(45)], ['Seguinte.']])
  })

  test('sem pontuação nenhuma, nenhum parágrafo passa do teto', ({ assert }) => {
    const segments = timeline(Array.from({ length: 60 }, () => words(10, '')))
    const groups = paragraphs(segments)
    assert.isAbove(groups.length, 1)
    for (const group of groups) {
      const count = group.reduce((sum, one) => sum + one.text.split(' ').length, 0)
      assert.isAtMost(count, HARD_WORDS + 10)
    }
    assert.deepEqual(groups.flat(), segments)
  })

  test('trecho vazio (esvaziado no editor) fica no parágrafo e não decide a quebra', ({
    assert,
  }) => {
    const segments = timeline([words(25), '', 'Nova ideia.'], { 1: 100, 2: PAUSE_MS })
    const groups = paragraphs(segments)
    assert.deepEqual(groups.flat(), segments)
    assert.deepEqual(texts(groups), [[words(25), ''], ['Nova ideia.']])
  })

  test('aspas e reticências fecham frase; abrir aspas em minúscula continua', ({ assert }) => {
    const quoted = timeline([words(25, '.”'), 'Outra.'], { 1: PAUSE_MS })
    assert.lengthOf(paragraphs(quoted), 2)
    const dots = timeline([words(25, '…'), 'Outra.'], { 1: PAUSE_MS })
    assert.lengthOf(paragraphs(dots), 2)
    const open = timeline([words(25), '“e assim seguiu.”'], { 1: PAUSE_MS })
    assert.lengthOf(paragraphs(open), 1)
  })
})
