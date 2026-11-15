import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

/**
 * Usuário desativado com sessão aberta: encerra a sessão na próxima
 * requisição. Roda depois do `auth`, que já carregou o usuário do banco.
 */
export default class ActiveUserMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const user = ctx.auth.user
    if (user?.disabledAt) {
      await ctx.auth.use('web').logout()
      return ctx.response.redirect('/entrar?erro=disabled')
    }
    return next()
  }
}
