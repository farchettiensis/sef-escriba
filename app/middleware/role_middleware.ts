import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import type { Role } from '#models/user'

/** `middleware.role(['admin'])`: 403 se o papel do usuário não está na lista. */
export default class RoleMiddleware {
  async handle(ctx: HttpContext, next: NextFn, roles: Role[]) {
    const user = ctx.auth.getUserOrFail()
    if (!roles.includes(user.role)) {
      return ctx.response.forbidden('Você não tem permissão para acessar esta página.')
    }
    return next()
  }
}
