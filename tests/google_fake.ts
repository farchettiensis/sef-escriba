import app from '@adonisjs/core/services/app'
import type { HttpContext } from '@adonisjs/core/http'
import { GoogleOAuth, type GoogleCallback } from '#services/google_oauth'
import type { GoogleProfile } from '#services/sign_in_service'

/**
 * Troca o Google por um retorno fixo. O Ally não tem fake; o controller
 * recebe GoogleOAuth pelo container, então os testes trocam a classe.
 */
class FakeGoogleOAuth extends GoogleOAuth {
  constructor(private result: GoogleCallback) {
    super()
  }

  override async redirect(ctx: HttpContext) {
    ctx.response.redirect('https://accounts.google.com/o/oauth2/v2/auth?fake=1')
  }

  override async callback() {
    return this.result
  }
}

export function fakeGoogle(profile: Partial<GoogleProfile> | GoogleCallback = {}) {
  const result: GoogleCallback =
    'ok' in profile
      ? (profile as GoogleCallback)
      : {
          ok: true,
          profile: {
            id: 'google-maria',
            email: 'maria@gmail.com',
            emailVerified: true,
            name: 'Maria Silva',
            avatarUrl: null,
            ...(profile as Partial<GoogleProfile>),
          },
        }
  app.container.swap(GoogleOAuth, () => new FakeGoogleOAuth(result))
  return () => app.container.restore(GoogleOAuth)
}
