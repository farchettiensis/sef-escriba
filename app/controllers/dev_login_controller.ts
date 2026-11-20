import type { HttpContext } from '@adonisjs/core/http'
import { errors } from '@vinejs/vine'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import { normalizeEmail } from '#domain/email'
import { audit } from '#services/audit'
import { devUserValidator } from '#validators/dev_user'
import { DEV_LOGIN_PATH } from '#services/dev_login'

/**
 * Entrada de desenvolvimento (ADR 0011). As rotas só existem com DEV_LOGIN
 * fora da produção (`app/services/dev_login.ts`); aqui não se confere de novo.
 */
export default class DevLoginController {
  /** GET /dev/entrar: as pessoas ativas, para entrar como uma delas. */
  async show({ auth, session, view }: HttpContext) {
    const users = await User.query().whereNull('disabled_at').orderBy('role').orderBy('email')
    await auth.check()
    return view.render('pages/dev_entrar', {
      users,
      current: auth.user?.id ?? null,
      error: session.flashMessages.get('erro', null),
    })
  }

  /** POST /dev/entrar/:id: abre a sessão como a pessoa, como o login com Google faria. */
  async signIn({ auth, params, response }: HttpContext) {
    const user = await User.query().where('id', String(params.id)).whereNull('disabled_at').first()
    if (!user) return response.notFound('Pessoa não encontrada ou desativada.')

    await auth.use('web').login(user)
    await audit({
      action: 'dev_sign_in',
      actorId: user.id,
      subjectType: 'user',
      subjectId: user.id,
    })
    return response.redirect('/')
  }

  /** POST /dev/entrar: cria uma pessoa de teste, revisor ou leitor, sem conta Google. */
  async create({ request, response, session }: HttpContext) {
    let input: { email: string; papel: 'revisor' | 'leitor' }
    try {
      input = await devUserValidator.validate(request.only(['email', 'papel']))
    } catch (error) {
      if (!(error instanceof errors.E_VALIDATION_ERROR)) throw error
      session.flash('erro', 'Informe um e-mail válido e o papel revisor ou leitor.')
      return response.redirect(DEV_LOGIN_PATH)
    }

    const email = normalizeEmail(input.email)
    const created = await db.transaction(async (trx) => {
      if (await User.query({ client: trx }).where('email', email).first()) return null
      const user = await User.create(
        { email, role: input.papel, googleId: null, name: null },
        { client: trx }
      )
      await audit(
        {
          action: 'dev_user_created',
          subjectType: 'user',
          subjectId: user.id,
          data: { role: user.role },
        },
        trx
      )
      return user
    })
    if (!created) session.flash('erro', 'Já existe uma pessoa com esse e-mail.')
    return response.redirect(DEV_LOGIN_PATH)
  }
}
