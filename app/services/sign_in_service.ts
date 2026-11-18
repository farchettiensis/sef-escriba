import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Invitation from '#models/invitation'
import User from '#models/user'
import { normalizeEmail } from '#domain/email'
import { hashToken } from '#domain/tokens'
import { invitationState } from '#domain/invitation_state'
import { audit } from '#services/audit'

export type GoogleProfile = {
  id: string
  email: string
  emailVerified: boolean
  name: string | null
  avatarUrl: string | null
}

export type SignInFailure =
  | 'email_not_verified'
  | 'not_invited'
  | 'disabled'
  | 'invitation_invalid'
  | 'invitation_email_mismatch'

export type SignInResult = { ok: true; user: User } | { ok: false; reason: SignInFailure }

const fail = (reason: SignInFailure): SignInResult => ({ ok: false, reason })

/**
 * Decide se uma conta Google entra no Escriba. Sem HTTP e sem Google: o
 * controller traduz o retorno do Ally num GoogleProfile e chama isto.
 *
 * Regras, nesta ordem:
 *   1. E-mail não verificado pelo Google: recusa.
 *   2. Com token de convite: o convite precisa estar pendente e ser para o
 *      mesmo e-mail. Aceitar cria (ou completa) o usuário numa transação.
 *   3. Sem convite: só entra quem já é usuário (ou admin pré-autorizado).
 */
export async function resolveSignIn(
  profile: GoogleProfile,
  inviteToken: string | null
): Promise<SignInResult> {
  if (!profile.emailVerified) return fail('email_not_verified')

  const email = normalizeEmail(profile.email)
  if (inviteToken) return acceptInvitation(profile, email, inviteToken)
  return signInExisting(profile, email)
}

async function acceptInvitation(
  profile: GoogleProfile,
  email: string,
  token: string
): Promise<SignInResult> {
  return db.transaction(async (trx) => {
    /* Trava a linha: dois cliques no mesmo link não aceitam duas vezes. */
    const invitation = await Invitation.query({ client: trx })
      .where('token_hash', hashToken(token))
      .forUpdate()
      .first()
    if (!invitation || invitationState(invitation, DateTime.now()) !== 'pending') {
      return fail('invitation_invalid')
    }
    if (invitation.email !== email) return fail('invitation_email_mismatch')

    const byGoogle = await User.query({ client: trx }).where('google_id', profile.id).first()
    const byEmail = await User.query({ client: trx }).where('email', email).forUpdate().first()

    /* A conta Google já pertence a outro usuário, com outro e-mail. */
    if (byGoogle && byGoogle.id !== byEmail?.id) return fail('invitation_invalid')
    /* O e-mail já é de outra conta Google. */
    if (byEmail?.disabledAt) return fail('disabled')
    /* Quem já tem conta vinculada não muda de papel por convite: isso é em Pessoas. */
    if (byEmail?.googleId) return fail('invitation_invalid')

    const user = byEmail ?? new User()
    user.useTransaction(trx)
    user.email = email
    /* Admin pré-autorizado não é rebaixado pelo papel do convite. */
    if (user.role !== 'admin') user.role = invitation.role
    applyProfile(user, profile)
    await user.save()

    invitation.useTransaction(trx)
    invitation.acceptedAt = DateTime.now()
    invitation.acceptedBy = user.id
    await invitation.save()

    /* Os outros convites pendentes para o mesmo e-mail perdem o sentido. */
    await Invitation.query({ client: trx })
      .where('email', email)
      .whereNot('id', invitation.id)
      .whereNull('accepted_at')
      .whereNull('revoked_at')
      .update({ revoked_at: new Date() })

    await audit(
      {
        action: 'invitation_accepted',
        actorId: user.id,
        subjectType: 'invitation',
        subjectId: invitation.id,
        data: { role: user.role },
      },
      trx
    )
    /* Aceitar também é entrar: o "Último acesso" do painel sai daqui. */
    await signedIn(user, trx)
    return { ok: true as const, user }
  })
}

async function signInExisting(profile: GoogleProfile, email: string): Promise<SignInResult> {
  return db.transaction(async (trx) => {
    const user =
      (await User.query({ client: trx }).where('google_id', profile.id).forUpdate().first()) ??
      (await User.query({ client: trx }).where('email', email).forUpdate().first())

    if (!user) return fail('not_invited')
    /* Mesmo e-mail, outra conta Google: não é a pessoa que foi convidada. */
    if (user.googleId && user.googleId !== profile.id) return fail('not_invited')
    if (user.disabledAt) return fail('disabled')

    user.useTransaction(trx)
    applyProfile(user, profile)
    await user.save()

    await signedIn(user, trx)
    return { ok: true as const, user }
  })
}

/**
 * Vincula a conta Google e atualiza o avatar. O nome do Google só preenche um
 * nome vazio: o nome de exibição escolhido no perfil não é sobrescrito.
 */
function applyProfile(user: User, profile: GoogleProfile) {
  user.googleId = profile.id
  user.avatarUrl = profile.avatarUrl
  if (!user.name) user.name = profile.name
}

function signedIn(user: User, trx: TransactionClientContract) {
  return audit(
    { action: 'signed_in', actorId: user.id, subjectType: 'user', subjectId: user.id },
    trx
  )
}
