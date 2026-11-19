export const MESSAGE_STATUSES = [
  'enviando',
  'enviada',
  'processando',
  'pronta',
  'em_revisao',
  'aprovada',
  'falhou',
] as const

export type MessageStatus = (typeof MESSAGE_STATUSES)[number]

const transitions: Record<MessageStatus, readonly MessageStatus[]> = {
  enviando: ['enviada', 'falhou'],
  enviada: ['processando', 'falhou'],
  processando: ['pronta', 'falhou'],
  pronta: ['em_revisao'],
  em_revisao: ['aprovada'],
  aprovada: ['em_revisao'],
  falhou: ['enviada'],
}

export function canTransition(from: MessageStatus, to: MessageStatus): boolean {
  return transitions[from]?.includes(to) ?? false
}
