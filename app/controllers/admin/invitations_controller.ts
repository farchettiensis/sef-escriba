import type { HttpContext } from '@adonisjs/core/http'
import { errors as vineErrors } from '@vinejs/vine'
import { invitationValidator } from '#validators/invitation'
import { REMOVED_NAME, isRemovedEmail } from '#domain/removed_person'
import {
  AlreadyAUser,
  UserDisabled,
  InvitationNotChangeable,
  createInvitation,
  listInvitations,
  reissueInvitation,
  revokeInvitation,
} from '#services/invitation_service'
import { dayMonth } from '#services/format'
import type { InvitationState } from '#domain/invitation_state'
import type Invitation from '#models/invitation'

const ROLE_LABEL = { revisor: 'Revisor', leitor: 'Leitor' } as const

const STATE_CLASS: Record<InvitationState, string> = {
  pending: 'pendente',
  accepted: 'aceito',
  revoked: 'revogado',
  expired: 'expirado',
}

function stateLabel(invitation: Invitation, state: InvitationState) {
  switch (state) {
    case 'pending':
      return `Pendente, vale até ${dayMonth(invitation.expiresAt)}`
    case 'accepted':
      return `Aceito em ${dayMonth(invitation.acceptedAt!)}`
    case 'revoked':
      return `Revogado em ${dayMonth(invitation.revokedAt!)}`
    case 'expired':
      return `Expirado em ${dayMonth(invitation.expiresAt)}`
  }
}

export default class InvitationsController {
  /**
   * GET /admin/convites. O link de um convite recém-criado chega por flash e
   * aparece uma vez só: o banco guarda apenas o hash do token.
   */
  async index(ctx: HttpContext) {
    return this.render(ctx, {})
  }

  async store(ctx: HttpContext) {
    const { auth, request, response, session } = ctx
    const input = { email: request.input('email'), role: request.input('role') }

    let data
    try {
      data = await invitationValidator.validate(input)
    } catch (error) {
      if (error instanceof vineErrors.E_VALIDATION_ERROR) {
        const fieldErrors: Record<string, string> = {}
        for (const message of error.messages as { field: string; message: string }[]) {
          fieldErrors[message.field] ??= message.message
        }
        response.status(422)
        return this.render(ctx, { fieldErrors, input })
      }
      throw error
    }

    try {
      const { invitation, link } = await createInvitation({
        email: data.email,
        role: data.role,
        invitedBy: auth.getUserOrFail(),
      })
      session.flash('linkCriado', { email: invitation.email, role: invitation.role, link })
    } catch (error) {
      if (error instanceof AlreadyAUser) {
        response.status(422)
        return this.render(ctx, { alreadyUser: data.email.trim().toLowerCase(), input })
      }
      if (error instanceof UserDisabled) {
        response.status(422)
        return this.render(ctx, { disabledUser: data.email.trim().toLowerCase(), input })
      }
      throw error
    }
    return response.redirect('/admin/convites')
  }

  async revoke({ auth, params, response, session }: HttpContext) {
    try {
      await revokeInvitation(String(params.id), auth.getUserOrFail())
      session.flash('aviso', 'Convite revogado.')
    } catch (error) {
      if (!(error instanceof InvitationNotChangeable)) throw error
      session.flash('erro', 'Este convite não pode mais ser revogado.')
    }
    return response.redirect('/admin/convites')
  }

  async reissue({ auth, params, response, session }: HttpContext) {
    try {
      const { invitation, link } = await reissueInvitation(String(params.id), auth.getUserOrFail())
      session.flash('linkCriado', { email: invitation.email, role: invitation.role, link })
    } catch (error) {
      if (!(error instanceof InvitationNotChangeable)) throw error
      session.flash('erro', 'Este convite não pode mais ser reemitido.')
    }
    return response.redirect('/admin/convites')
  }

  private async render(
    { view, session }: HttpContext,
    extra: {
      fieldErrors?: Record<string, string>
      input?: { email?: string; role?: string }
      alreadyUser?: string
      disabledUser?: string
    }
  ) {
    const items = await listInvitations()
    const rows = items.map(({ invitation, state }) => ({
      id: invitation.id,
      /* Dados removidos (T11): o convite fica, sem o e-mail. */
      email: isRemovedEmail(invitation.email) ? REMOVED_NAME : invitation.email,
      removed: isRemovedEmail(invitation.email),
      role: ROLE_LABEL[invitation.role],
      state,
      stateLabel: stateLabel(invitation, state),
      stateClass: STATE_CLASS[state],
      createdOn: dayMonth(invitation.createdAt),
      canRevoke: state === 'pending',
      canReissue: state !== 'accepted' && !isRemovedEmail(invitation.email),
    }))
    const pending = rows.filter((row) => row.state === 'pending').length
    const created = session.flashMessages.get('linkCriado') as
      { email: string; role: 'revisor' | 'leitor'; link: string } | undefined

    return view.render('pages/admin/convites', {
      rows,
      pending,
      created: created ? { ...created, role: ROLE_LABEL[created.role].toLowerCase() } : null,
      notice: session.flashMessages.get('aviso') ?? null,
      error: session.flashMessages.get('erro') ?? null,
      fieldErrors: extra.fieldErrors ?? {},
      input: extra.input ?? {},
      alreadyUser: extra.alreadyUser ?? null,
      disabledUser: extra.disabledUser ?? null,
    })
  }
}
