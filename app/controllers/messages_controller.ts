import type { HttpContext } from '@adonisjs/core/http'
import { canPerformMessageAction } from '#domain/permissions'
import { findVisibleOrFail } from '#services/message_visibility'
import { RETRIES_PER_DAY, retryMessage } from '#services/retry'

export default class MessagesController {
  /**
   * POST /mensagens/:id/tentar-de-novo (C10, C13, C22). Responde JSON, como
   * o envio; a tela do acervo (#22) mostra o motivo de cada recusa.
   */
  async retry({ auth, params, response }: HttpContext) {
    const user = auth.getUserOrFail()
    if (!canPerformMessageAction(user, 'reprocessar')) {
      return response.forbidden({ erro: 'Sem permissão' })
    }
    const message = await findVisibleOrFail(user, String(params.id))

    const result = await retryMessage(user, message.id)
    if (result.ok) {
      return response.ok({
        id: message.id,
        status: 'enviada',
        tentativasHoje: result.attemptsToday,
        limite: RETRIES_PER_DAY,
      })
    }
    if (result.reason === 'limit') {
      return response.tooManyRequests({
        erro: `Já tentamos ${RETRIES_PER_DAY} vezes hoje.`,
        detalhe: 'Tente de novo amanhã.',
      })
    }
    return response.conflict({
      erro: 'A mensagem não está mais com falha.',
      detalhe: 'Recarregue a página.',
    })
  }
}
