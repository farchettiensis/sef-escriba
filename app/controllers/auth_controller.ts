import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import { GoogleOAuth } from '#services/google_oauth'
import { resolveSignIn } from '#services/sign_in_service'

export { profileFromAlly } from '#services/google_oauth'

const INVITE_TOKEN = 'inviteToken'

@inject()
export default class AuthController {
  constructor(private google: GoogleOAuth) {}

  /** GET /entrar. Página própria na Task 7. */
  async showSignIn({ response }: HttpContext) {
    return response.type('text/plain').send('Entrar com Google')
  }

  /** GET /convite/:token. Guarda o token para o retorno do Google. */
  async showInvitation({ params, session, response }: HttpContext) {
    session.put(INVITE_TOKEN, String(params.token))
    return response.type('text/plain').send('Convite')
  }

  async redirect(ctx: HttpContext) {
    return this.google.redirect(ctx)
  }

  async callback(ctx: HttpContext) {
    const { auth, session, response } = ctx
    const google = await this.google.callback(ctx)
    if (!google.ok) return response.redirect('/entrar?erro=google')

    const inviteToken: string | null = session.pull(INVITE_TOKEN, null)
    const result = await resolveSignIn(google.profile, inviteToken)
    if (!result.ok) return response.redirect(`/entrar?erro=${result.reason}`)

    await auth.use('web').login(result.user)
    return response.redirect('/')
  }

  async signOut({ auth, response }: HttpContext) {
    await auth.use('web').logout()
    return response.redirect('/entrar')
  }
}
