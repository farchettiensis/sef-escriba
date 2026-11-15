import type { DateTime } from 'luxon'

export type InvitationState = 'pending' | 'accepted' | 'revoked' | 'expired'

type Timestamps = {
  acceptedAt: DateTime | null
  revokedAt: DateTime | null
  expiresAt: DateTime
}

/**
 * Estado de um convite, calculado e nunca gravado.
 *
 * Precedência: aceito, revogado, expirado, pendente. Um convite aceito que
 * depois passou da validade continua "aceito" no histórico.
 */
export function invitationState(inv: Timestamps, now: DateTime): InvitationState {
  if (inv.acceptedAt) return 'accepted'
  if (inv.revokedAt) return 'revoked'
  if (inv.expiresAt <= now) return 'expired'
  return 'pending'
}
