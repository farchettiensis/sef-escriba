/*
|--------------------------------------------------------------------------
| Parágrafos da transcrição (#68)
|--------------------------------------------------------------------------
|
| O motor entrega segmentos de poucos segundos; a leitura os junta em
| parágrafos. É só apresentação: cada segmento continua inteiro, na mesma
| ordem, com o seu texto, a sua posição e os seus tempos. Nada se grava.
|
| Um parágrafo termina antes de um segmento quando o anterior fecha uma
| frase e o seguinte não começa em minúscula, e além disso:
| - houve uma pausa de PAUSE_MS e o parágrafo já tem MIN_WORDS; ou
| - o parágrafo já passou de TARGET_WORDS (quebra no primeiro fim de frase).
| Sem ponto final, quebra só com uma pausa longa (LONG_PAUSE_MS) num
| parágrafo já comprido, ou depois de MAX_WORDS numa pausa qualquer. Um
| parágrafo nunca passa de HARD_WORDS, para a transcrição sem pontuação não
| virar um bloco só.
|
| Frase que atravessa segmentos não se quebra: só fim de frase (ou pausa
| longa num parágrafo grande) abre outro parágrafo, e segmento que começa em
| minúscula continua o anterior. Segmento curto ("Venho", "esta noite") só
| se junta aos vizinhos. Segmento vazio (esvaziado no editor) conta zero
| palavras e fica no parágrafo em que caiu.
|
*/

export const PAUSE_MS = 1500
export const LONG_PAUSE_MS = 3000
export const MIN_WORDS = 20
export const TARGET_WORDS = 90
export const MAX_WORDS = 160
export const HARD_WORDS = 220

export type Timed = { startMs: number; endMs: number; text: string }

const SENTENCE_END = /[.!?…]["'”’»)\]]*$/u
const STARTS_LOWERCASE = /^["'“‘«(]*\p{Ll}/u

function wordCount(text: string) {
  const trimmed = text.trim()
  return trimmed ? trimmed.split(/\s+/u).length : 0
}

function breaksBefore(previous: Timed, next: Timed, words: number) {
  if (words === 0) return false
  if (words >= HARD_WORDS) return true
  const gap = next.startMs - previous.endMs
  const closed = SENTENCE_END.test(previous.text.trim())
  const continues = STARTS_LOWERCASE.test(next.text.trim())
  if (closed && !continues) {
    if (gap >= PAUSE_MS && words >= MIN_WORDS) return true
    if (words >= TARGET_WORDS) return true
  }
  if (!continues && gap >= LONG_PAUSE_MS && words >= 2 * MIN_WORDS) return true
  return words >= MAX_WORDS && gap >= PAUSE_MS / 2
}

/** Os segmentos, na mesma ordem e os mesmos objetos, agrupados em parágrafos. */
export function paragraphs<T extends Timed>(segments: readonly T[]): T[][] {
  const groups: T[][] = []
  let current: T[] = []
  let words = 0
  let last: T | null = null
  for (const segment of segments) {
    if (last && breaksBefore(last, segment, words)) {
      groups.push(current)
      current = []
      words = 0
    }
    current.push(segment)
    words += wordCount(segment.text)
    /* O vazio não decide a quebra seguinte: vale o último trecho com texto. */
    if (segment.text.trim() || !last) last = segment
  }
  if (current.length) groups.push(current)
  return groups
}
