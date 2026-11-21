import type { HttpContext } from '@adonisjs/core/http'
import { Exception } from '@adonisjs/core/exceptions'
import { errors as vineErrors } from '@vinejs/vine'
import User from '#models/user'
import Version from '#models/version'
import { canPerformMessageAction, type MessageAction } from '#domain/permissions'
import { findVisibleOrFail } from '#services/message_visibility'
import { canReview, findReadableOrFail, meetingDay, meetingOf, statusView } from '#services/archive'
import {
  approve,
  concludeDraft,
  discardDraft,
  openReview,
  reopen,
  reviewSummary,
  saveDraft,
  takeReview,
  nameOf,
  versionByNumber,
  versionsOf,
} from '#services/drafts'
import {
  approveValidator,
  discardValidator,
  revisionValidator,
  saveDraftValidator,
} from '#validators/draft'
import { clock, dateTime, hourMinute, longDate, minutes, since } from '#services/format'
import { paragraphs } from '#domain/paragraphs'

/*
 * Revisão (#23). As rotas exigem revisor ou admin (`middleware.role`); cada
 * ação confere de novo a sua regra (C14) e a visibilidade (C13). Recusas do
 * rascunho respondem sozinhas, com o JSON que o editor mostra (`DraftRefused`).
 */
export default class ReviewController {
  /** Confere a ação (C14) e devolve a mensagem visível (C13), ou responde 403. */
  private async authorize(
    { auth, params, response }: HttpContext,
    action: MessageAction
  ): Promise<{ user: User; messageId: string } | null> {
    const user = auth.getUserOrFail()
    if (!canPerformMessageAction(user, action)) {
      response.forbidden({ erro: 'Sem permissão' })
      return null
    }
    const message = await findVisibleOrFail(user, String(params.id))
    return { user, messageId: message.id }
  }

  /** Valida o corpo; corpo fora do formato é 422 em JSON, para o editor. */
  private async input<T>(
    ctx: HttpContext,
    validator: { validate: (data: unknown) => Promise<T> }
  ): Promise<T | null> {
    try {
      return await validator.validate(ctx.request.body())
    } catch (error) {
      if (error instanceof vineErrors.E_VALIDATION_ERROR) {
        ctx.response.unprocessableEntity({
          erro: 'O pedido não está no formato esperado.',
          detalhe: 'Recarregue a página.',
        })
        return null
      }
      throw error
    }
  }

  /** GET /mensagens/:id/revisao: abre a revisão (pronta vira em revisão). */
  async show(ctx: HttpContext) {
    const { auth, params, response, view } = ctx
    const user = auth.getUserOrFail()
    if (!canPerformMessageAction(user, 'editar')) return response.forbidden('Sem permissão')
    const found = await findReadableOrFail(user, String(params.id))
    /* Processando ou com falha: volta à leitura. A mesma regra decide os links (canReview). */
    if (!canReview(found, user)) return response.redirect(`/mensagens/${found.id}`)

    const { message, holder } = await openReview(user, found.id)
    /* Em sequência: o PGlite dos testes tem uma sessão só. */
    const meeting = await meetingOf(message)
    const summary = await reviewSummary(message)
    const approved =
      message.approvedVersionId && message.approvedVersionId !== summary.latest?.id
        ? await Version.find(message.approvedVersionId)
        : summary.latest
    const editing = message.status === 'em_revisao' && holder?.id === user.id
    return view.render('pages/revisao', {
      message,
      meeting,
      status: statusView(message, user),
      segments: summary.draft,
      paragraphs: paragraphs(summary.draft),
      latest: summary.latest,
      versionCount: summary.versionCount,
      concluded: summary.concluded,
      restartable: summary.restartable,
      approvedNumber: message.approvedVersionId ? approved?.number : null,
      holder,
      editing,
      longDate,
      meetingDay,
      minutes,
      clock,
      dateTime,
      since,
      nameOf,
    })
  }

  /** POST /mensagens/:id/revisao/assumir (C10: `message_review_taken`). */
  async take(ctx: HttpContext) {
    const allowed = await this.authorize(ctx, 'editar')
    if (!allowed) return
    await takeReview(allowed.user, allowed.messageId)
    return ctx.response.ok({ ok: true })
  }

  /** POST /mensagens/:id/rascunho (C19): só com a revisão que o editor leu. */
  async save(ctx: HttpContext) {
    const allowed = await this.authorize(ctx, 'editar')
    if (!allowed) return
    const input = await this.input(ctx, saveDraftValidator)
    if (!input) return
    /* Trecho esvaziado chega como null (bodyparser) e é gravado vazio. */
    const changes = input.trechos.map(({ posicao, texto }) => ({ posicao, texto: texto ?? '' }))
    const saved = await saveDraft(allowed.user, allowed.messageId, input.revisao, changes)
    return ctx.response.ok({ revisao: saved.revision, salvoAs: hourMinute(saved.savedAt) })
  }

  /** POST /mensagens/:id/rascunho/descartar: à última versão ou, com `destino: 'transcricao'`, ao motor. */
  async discard(ctx: HttpContext) {
    const allowed = await this.authorize(ctx, 'editar')
    if (!allowed) return
    const input = await this.input(ctx, discardValidator)
    if (!input) return
    const discarded = await discardDraft(
      allowed.user,
      allowed.messageId,
      input.revisao,
      input.destino
    )
    return ctx.response.ok({ revisao: discarded.revision })
  }

  /** POST /mensagens/:id/versoes: "Concluir edição" (C19). */
  async conclude(ctx: HttpContext) {
    const allowed = await this.authorize(ctx, 'concluir_edicao')
    if (!allowed) return
    const input = await this.input(ctx, revisionValidator)
    if (!input) return
    const done = await concludeDraft(allowed.user, allowed.messageId, input.revisao)
    return ctx.response.ok({ versao: done.version.number, revisao: done.revision })
  }

  /** POST /mensagens/:id/aprovar */
  async approve(ctx: HttpContext) {
    const allowed = await this.authorize(ctx, 'aprovar')
    if (!allowed) return
    const input = await this.input(ctx, approveValidator)
    if (!input) return
    const done = await approve(allowed.user, allowed.messageId, input.revisao, input.versao)
    return ctx.response.ok({ versao: done.version.number })
  }

  /** POST /mensagens/:id/voltar-para-revisao */
  async reopen(ctx: HttpContext) {
    const allowed = await this.authorize(ctx, 'editar')
    if (!allowed) return
    await reopen(allowed.user, allowed.messageId)
    return ctx.response.ok({ ok: true })
  }

  /** GET /mensagens/:id/versoes: a lista, com a última aberta. */
  versions(ctx: HttpContext) {
    return this.renderVersions(ctx)
  }

  /** GET /mensagens/:id/versoes/:numero: a lista, com essa aberta. */
  version(ctx: HttpContext) {
    return this.renderVersions(ctx)
  }

  private async renderVersions({ auth, params, response, view }: HttpContext) {
    const user = auth.getUserOrFail()
    if (!canPerformMessageAction(user, 'editar')) return response.forbidden('Sem permissão')
    const message = await findReadableOrFail(user, String(params.id))
    const versions = await versionsOf(message.id)
    const number = params.numero === undefined ? versions[0]?.number : Number(params.numero)
    /* Só a versão aberta carrega o instantâneo. */
    const selected = number === undefined ? null : await versionByNumber(message.id, number)
    if (params.numero !== undefined && !selected) {
      throw new Exception('Versão não encontrada', { status: 404, code: 'E_VERSION_NOT_FOUND' })
    }

    const authorIds = [...new Set(versions.map((one) => one.authorId))]
    const authors = authorIds.length ? await User.query().whereIn('id', authorIds) : []
    const authorName = (id: string) => nameOf(authors.find((one) => one.id === id))
    return view.render('pages/versoes', {
      message,
      versions,
      selected,
      segments: selected ? [...selected.segments].sort((a, b) => a.position - b.position) : [],
      authorName,
      dateTime,
      clock,
    })
  }
}
