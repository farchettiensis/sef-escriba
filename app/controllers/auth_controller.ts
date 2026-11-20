import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import { GoogleOAuth } from '#services/google_oauth'
import { resolveSignIn, type SignInFailure } from '#services/sign_in_service'
import { findInvitationByToken } from '#services/invitation_service'
import { devLoginEnabled } from '#services/dev_login'
import env from '#start/env'

export { profileFromAlly } from '#services/google_oauth'

const INVITE_TOKEN = 'inviteToken'

/** Textos de /entrar?erro=<motivo>. Um motivo desconhecido não mostra nada. */
const SIGN_IN_ERRORS: Record<SignInFailure | 'google', string> = {
  not_invited: 'Seu acesso ainda não foi liberado. Peça um convite a um administrador.',
  disabled: 'Seu acesso foi desativado. Fale com um administrador.',
  email_not_verified: 'Sua conta Google não tem o e-mail verificado.',
  invitation_invalid: 'Este convite não é mais válido. Peça um novo convite.',
  invitation_email_mismatch:
    'Este convite foi enviado para outro e-mail. Entre com a conta Google desse e-mail.',
  google: 'A entrada com Google não foi concluída. Tente de novo.',
}

/** Tokens são base64url de 32 bytes; qualquer outra coisa não vira URL. */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{20,64}$/

@inject()
export default class AuthController {
  constructor(private google: GoogleOAuth) {}

  async showSignIn({ auth, request, response, session, view }: HttpContext) {
    if (await auth.check()) return response.redirect('/')
    const reason = String(request.input('erro', ''))
    const errorMessage = Object.hasOwn(SIGN_IN_ERRORS, reason)
      ? SIGN_IN_ERRORS[reason as keyof typeof SIGN_IN_ERRORS]
      : null
    return view.render('pages/entrar', {
      devLogin: devLoginEnabled({ nodeEnv: env.get('NODE_ENV'), flag: env.get('DEV_LOGIN') }),
      errorMessage,
      signedOut: session.flashMessages.has('saiu'),
    })
  }

  /**
   * GET /convite/:token. Guarda o token na sessão para o retorno do Google,
   * a menos que já haja alguém conectado: o convite nunca é anexado à conta
   * de outra pessoa. A rota é aberta, então o `activeUser` não roda: uma
   * sessão de quem foi desativado é encerrada aqui, e a página segue como para
   * quem não entrou (num computador compartilhado, o convite pode ser de outra
   * pessoa).
   */
  async showInvitation({ auth, params, session, view }: HttpContext) {
    const token = String(params.token)

    let signedIn = await auth.check()
    if (signedIn && auth.user!.disabledAt) {
      await auth.use('web').logout()
      signedIn = false
    }

    if (signedIn) {
      session.forget(INVITE_TOKEN)
      return view.render('pages/convite', {
        signedInAs: auth.user!.email,
        token: TOKEN_SHAPE.test(token) ? token : '',
      })
    }

    const found = await findInvitationByToken(token)
    if (!found || found.state !== 'pending') {
      session.forget(INVITE_TOKEN)
      return view.render('pages/convite', { invitation: null })
    }

    session.put(INVITE_TOKEN, token)
    return view.render('pages/convite', {
      invitation: found.invitation,
      expiresOn: found.invitation.expiresAt.setZone('America/Sao_Paulo').toFormat('dd/MM/yyyy'),
    })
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
    return response.redirect(inviteToken ? '/perfil?bem-vindo=1' : '/')
  }

  /** POST /sair. Com `convite`, volta para a página do convite depois de sair. */
  async signOut({ auth, request, response, session }: HttpContext) {
    await auth.use('web').logout()
    const token = String(request.input('convite', ''))
    if (TOKEN_SHAPE.test(token)) return response.redirect(`/convite/${token}`)
    session.flash('saiu', true)
    return response.redirect('/entrar')
  }
}
