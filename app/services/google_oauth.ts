import type { HttpContext } from '@adonisjs/core/http'
import type { AllyUserContract, GoogleToken } from '@adonisjs/ally/types'
import type { GoogleProfile } from '#services/sign_in_service'

export type GoogleCallback =
  | { ok: true; profile: GoogleProfile }
  | { ok: false; reason: 'cancelled' | 'state_mismatch' | 'error' }

export function profileFromAlly(user: AllyUserContract<GoogleToken>): GoogleProfile {
  return {
    id: user.id,
    email: user.email ?? '',
    emailVerified: user.emailVerificationState === 'verified',
    name: user.name || null,
    avatarUrl: user.avatarUrl || null,
  }
}

/**
 * A conversa com o Google, isolada. O controller recebe esta classe pelo
 * container e os testes a trocam (o Ally não tem fake).
 */
export class GoogleOAuth {
  /** Redireciona para o Google, gravando o cookie de state (proteção CSRF do OAuth). */
  async redirect(ctx: HttpContext): Promise<void> {
    await ctx.ally.use('google').redirect()
  }

  async callback(ctx: HttpContext): Promise<GoogleCallback> {
    const google = ctx.ally.use('google')
    if (google.accessDenied()) return { ok: false, reason: 'cancelled' }
    if (google.stateMisMatch()) return { ok: false, reason: 'state_mismatch' }
    if (google.hasError()) return { ok: false, reason: 'error' }
    return { ok: true, profile: profileFromAlly(await google.user()) }
  }
}
