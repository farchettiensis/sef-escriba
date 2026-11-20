import edge from 'edge.js'
import { canPerformMessageAction } from '#domain/permissions'

/** Iniciais para o avatar quando não há foto: "Maria Silva" vira "MS". */
edge.global('initials', (text: string) => {
  const words = String(text ?? '')
    .replace(/@.*/, '')
    .split(/[\s._-]+/)
    .filter(Boolean)
  const letters =
    words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] ?? '?').slice(0, 2)
  return letters.toUpperCase()
})

/* A mesma regra das rotas (C14), para mostrar ou esconder um link. Não autoriza nada. */
edge.global('can', canPerformMessageAction)

/* [0, 1, ..., n - 1], para repetir um elemento n vezes numa view (a onda do "processando"). */
edge.global('range', (n: number) => Array.from({ length: n }, (_, index) => index))
