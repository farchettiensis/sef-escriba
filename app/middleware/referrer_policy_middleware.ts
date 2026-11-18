import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

/**
 * `Referrer-Policy: same-origin` em toda resposta, inclusive nas páginas de
 * erro de rotas que não existem: a URL de um convite não vai como `Referer`
 * para outro site (C7 em docs/threat-model.md).
 */
export default class ReferrerPolicyMiddleware {
  handle(ctx: HttpContext, next: NextFn) {
    ctx.response.header('Referrer-Policy', 'same-origin')
    return next()
  }
}
