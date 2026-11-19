import limiter from '@adonisjs/limiter/services/main'

/* Retorno do Google: 20 por minuto por IP. */
export const googleCallbackThrottle = limiter.define('google_callback', ({ request }) => {
  return limiter.allowRequests(20).every('1 minute').usingKey(`ip_${request.ip()}`)
})

/* Convites criados (e reemitidos): 20 por hora por admin. */
export const invitationThrottle = limiter.define('invitations', ({ auth }) => {
  return limiter
    .allowRequests(20)
    .every('1 hour')
    .usingKey(`admin_${auth.user?.id ?? 'anonimo'}`)
})

/*
 * Envios aceitos: 15 por pessoa por dia (C9, C22). Conta só o pedido que
 * passou na validação; um envio abandonado ou descartado também conta.
 */
export const UPLOADS_PER_DAY = 15

export function uploadLimiter() {
  return limiter.use({ requests: UPLOADS_PER_DAY, duration: '1 day' })
}

export function uploadLimiterKey(userId: string) {
  return `envio_${userId}`
}
