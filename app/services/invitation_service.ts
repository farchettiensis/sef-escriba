import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import env from '#start/env'
import Invitation, { INVITATION_ROLES, type InvitationRole } from '#models/invitation'
import User from '#models/user'
import { normalizeEmail } from '#domain/email'
import { isRemovedEmail } from '#domain/removed_person'
import { hashToken, newToken } from '#domain/tokens'
import { invitationState, type InvitationState } from '#domain/invitation_state'
import { audit } from '#services/audit'

export const INVITATION_TTL_DAYS = 7

/** Já existe um usuário ativo com esse e-mail; convidar de novo não faz sentido. */
export class AlreadyAUser extends Error {
  constructor(email: string) {
    super(`${email} já é usuário do Escriba`)
    this.name = 'AlreadyAUser'
  }
}

/** A pessoa está desativada: o caminho de volta é reativá-la, não convidá-la. */
export class UserDisabled extends Error {
  constructor(email: string) {
    super(`${email} está desativada no Escriba`)
    this.name = 'UserDisabled'
  }
}

/** O convite não pode ser reemitido nem revogado (não existe ou já foi aceito). */
export class InvitationNotChangeable extends Error {
  constructor() {
    super('Este convite não pode mais ser alterado')
    this.name = 'InvitationNotChangeable'
  }
}

export type InvitationWithState = { invitation: Invitation; state: InvitationState }

function linkFor(token: string) {
  return `${env.get('APP_URL').replace(/\/+$/, '')}/convite/${token}`
}

/**
 * Cria um convite e devolve o link com o token. O token só existe aqui: o
 * banco guarda o hash, então o link não pode ser recuperado depois.
 */
export async function createInvitation(input: {
  email: string
  role: InvitationRole
  invitedBy: User
}): Promise<{ invitation: Invitation; link: string }> {
  if (!INVITATION_ROLES.includes(input.role)) {
    throw new Error(`Papel inválido para convite: ${String(input.role)}`)
  }
  const email = normalizeEmail(input.email)

  return db.transaction(async (trx) => {
    /* Travada: uma remoção de dados em curso termina antes, ou espera este convite e o limpa (C34). */
    const existing = await User.query({ client: trx }).where('email', email).forUpdate().first()
    if (existing?.disabledAt) throw new UserDisabled(email)
    if (existing?.googleId) throw new AlreadyAUser(email)

    const { token, hash } = newToken()
    const invitation = await Invitation.create(
      {
        email,
        role: input.role,
        tokenHash: hash,
        invitedBy: input.invitedBy.id,
        expiresAt: DateTime.now().plus({ days: INVITATION_TTL_DAYS }),
      },
      { client: trx }
    )
    await audit(
      {
        action: 'invitation_created',
        actorId: input.invitedBy.id,
        subjectType: 'invitation',
        subjectId: invitation.id,
        data: { email, role: input.role },
      },
      trx
    )
    return { invitation, link: linkFor(token) }
  })
}

export async function revokeInvitation(id: string, actor: User): Promise<void> {
  await db.transaction(async (trx) => {
    const invitation = await Invitation.query({ client: trx }).where('id', id).forUpdate().first()
    if (!invitation || invitation.acceptedAt) throw new InvitationNotChangeable()
    if (invitation.revokedAt) return

    invitation.revokedAt = DateTime.now()
    await invitation.save()
    await audit(
      {
        action: 'invitation_revoked',
        actorId: actor.id,
        subjectType: 'invitation',
        subjectId: invitation.id,
      },
      trx
    )
  })
}

/** Revoga o convite e cria outro com o mesmo e-mail e papel. */
export async function reissueInvitation(
  id: string,
  actor: User
): Promise<{ invitation: Invitation; link: string }> {
  return db.transaction(async (trx) => {
    const old = await Invitation.query({ client: trx }).where('id', id).forUpdate().first()
    /* De quem teve os dados removidos não se reemite: o e-mail já não existe. */
    if (!old || old.acceptedAt || isRemovedEmail(old.email)) throw new InvitationNotChangeable()

    old.revokedAt ??= DateTime.now()
    await old.save()

    const { token, hash } = newToken()
    const invitation = await Invitation.create(
      {
        email: old.email,
        role: old.role,
        tokenHash: hash,
        invitedBy: actor.id,
        expiresAt: DateTime.now().plus({ days: INVITATION_TTL_DAYS }),
      },
      { client: trx }
    )
    await audit(
      {
        action: 'invitation_reissued',
        actorId: actor.id,
        subjectType: 'invitation',
        subjectId: invitation.id,
        data: { replaces: old.id },
      },
      trx
    )
    return { invitation, link: linkFor(token) }
  })
}

export async function findInvitationByToken(token: string): Promise<InvitationWithState | null> {
  const invitation = await Invitation.findBy('tokenHash', hashToken(token))
  if (!invitation) return null
  return { invitation, state: invitationState(invitation, DateTime.now()) }
}

export async function listInvitations(): Promise<InvitationWithState[]> {
  const now = DateTime.now()
  const invitations = await Invitation.query().orderBy('created_at', 'desc')
  return invitations.map((invitation) => ({ invitation, state: invitationState(invitation, now) }))
}
