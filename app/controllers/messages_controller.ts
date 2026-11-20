import type { HttpContext } from '@adonisjs/core/http'
import string from '@adonisjs/core/helpers/string'
import User from '#models/user'
import { canPerformMessageAction } from '#domain/permissions'
import { findVisibleOrFail } from '#services/message_visibility'
import { RETRIES_PER_DAY, retryMessage } from '#services/retry'
import audioStorage, { READ_EXPIRES_IN } from '#services/audio_storage'
import { retryHelps } from '#services/failure_reasons'
import {
  archivePage,
  archiveSummary,
  findReadableOrFail,
  attemptsToday,
  canReview,
  meetingDay,
  meetingOf,
  pageNumber,
  readingSegments,
  seesDrafts,
  statusView,
} from '#services/archive'
import { clock, dateTime, fullDate, longDate, minutes } from '#services/format'

export default class MessagesController {
  /** GET / (C13): o acervo, por reunião, com o escopo de quem pede. */
  async index({ auth, request, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const archive = await archivePage(user, pageNumber(request.input('pagina')))
    return view.render('pages/acervo', {
      archive,
      summary: archiveSummary(archive, user),
      statusOf: (message: Parameters<typeof statusView>[0]) => statusView(message, user),
      /* #23: a que espera revisão abre direto na revisão; o resto, na leitura. */
      linkOf: (message: Parameters<typeof statusView>[0]) =>
        canReview(message, user) && message.status !== 'aprovada'
          ? `/mensagens/${message.id}/revisao`
          : `/mensagens/${message.id}`,
      seesDrafts: seesDrafts(user),
      longDate,
      meetingDay,
      minutes,
    })
  }

  /** GET /mensagens/:id (C13, C17): leitor lê a versão aprovada; revisor, o rascunho. */
  async show({ auth, params, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const message = await findReadableOrFail(user, String(params.id))
    const status = statusView(message, user)
    const drafts = seesDrafts(user)
    /* Em sequência: o PGlite dos testes tem uma sessão só, e consultas em paralelo abririam outra. */
    const meeting = await meetingOf(message)
    const segments = await readingSegments(message, user)
    const uploader = drafts ? await User.find(message.uploadedBy) : null
    return view.render('pages/leitura', {
      message,
      status,
      meeting,
      segments,
      seesDrafts: drafts,
      uploader,
      retryHelps: retryHelps(message.failureReason),
      attempts: attemptsToday(message),
      retriesPerDay: RETRIES_PER_DAY,
      canSend: canPerformMessageAction(user, 'enviar'),
      canReview: canReview(message, user),
      /* Exportar só quando há texto (C25); o servidor confere de novo o rascunho. */
      canExport: !status.pending && message.status !== 'falhou' && segments.length > 0,
      canDownload: canPerformMessageAction(user, 'baixar_audio'),
      longDate,
      fullDate,
      dateTime,
      meetingDay,
      minutes,
      clock,
    })
  }

  /** GET /mensagens/:id/situacao: o que a página pergunta a cada 5 s. */
  async status({ auth, params, response }: HttpContext) {
    const user = auth.getUserOrFail()
    const message = await findReadableOrFail(user, String(params.id))
    const view = statusView(message, user)
    response.header('Cache-Control', 'no-store')
    return { status: view.status, rotulo: view.label, podeTentarDeNovo: view.canRetry }
  }

  /**
   * GET /mensagens/:id/audio (C13, C17): uma URL de 1 hora do convertido,
   * assinada a cada pedido. O player pede outra quando ela vence. A URL não
   * vai para o HTML nem para o log.
   */
  async audio({ auth, params, response }: HttpContext) {
    const user = auth.getUserOrFail()
    const message = await findReadableOrFail(user, String(params.id))
    if (!message.convertedKey) return response.notFound({ erro: 'O áudio ainda não está pronto.' })
    const url = await audioStorage.playUrl(message)
    response.header('Cache-Control', 'no-store')
    return { url, validoPor: string.seconds.parse(READ_EXPIRES_IN) }
  }

  /**
   * POST /mensagens/:id/tentar-de-novo (C10, C13, C22). Responde JSON, como
   * o envio; o acervo e a leitura mostram o motivo de cada recusa.
   */
  async retry({ auth, params, response }: HttpContext) {
    const user = auth.getUserOrFail()
    if (!canPerformMessageAction(user, 'reprocessar')) {
      return response.forbidden({ erro: 'Sem permissão' })
    }
    const message = await findVisibleOrFail(user, String(params.id))
    /* O botão some na tela, mas a regra vale aqui (C14, C22): repetir não muda o resultado. */
    if (message.status === 'falhou' && !retryHelps(message.failureReason)) {
      return response.unprocessableEntity({
        erro: 'Tentar de novo não resolve.',
        detalhe: 'Confira o arquivo e envie outra vez.',
      })
    }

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
