import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import { REMOVED_NAME, removedEmail } from '#domain/removed_person'
import { audit } from '#services/audit'

/** Só se removem os dados de quem já está desativado. */
export class UserNotDisabled extends Error {
  constructor() {
    super('Desative o acesso antes de remover os dados')
    this.name = 'UserNotDisabled'
  }
}

/**
 * Apaga e-mail, nome, foto e o vínculo Google de uma pessoa desativada
 * (política de privacidade, seção 6; T11). O id fica: versões, mensagens e
 * auditoria continuam apontando para ele, com o nome "pessoa removida".
 *
 * Nos convites dela, o e-mail vira o mesmo marcador, os pendentes são
 * revogados, e o e-mail sai do registro de auditoria do convite. Sem
 * `google_id` e sem e-mail, a conta Google só volta com um convite novo, como
 * uma pessoa nova.
 *
 * Quem pode agir (admin, nunca sobre admin nem sobre si) é decidido por quem
 * chama (C4). Tudo numa transação, com a auditoria (C10).
 */
export async function removeUserData(userId: string, actor: User): Promise<void> {
  await db.transaction(async (trx) => {
    const user = await User.query({ client: trx }).where('id', userId).forUpdate().firstOrFail()
    if (!user.disabledAt) throw new UserNotDisabled()
    if (user.isRemoved) return

    const marker = removedEmail(user.id)
    const invitationIds = await trx
      .from('invitations')
      .where('email', user.email)
      .orWhere('accepted_by', user.id)
      .select('id')
    const ids = invitationIds.map((row) => row.id as string)

    if (ids.length > 0) {
      await trx
        .from('invitations')
        .whereIn('id', ids)
        .whereNull('accepted_at')
        .whereNull('revoked_at')
        .update({ revoked_at: new Date() })
      await trx.from('invitations').whereIn('id', ids).update({ email: marker })
      await trx
        .from('audit_events')
        .where('subject_type', 'invitation')
        .whereIn('subject_id', ids)
        .update({ data: trx.raw(`data - 'email'`) })
    }

    user.useTransaction(trx)
    user.email = marker
    user.name = REMOVED_NAME
    user.avatarUrl = null
    user.googleId = null
    await user.save()

    await audit(
      { action: 'user.data_removed', actorId: actor.id, subjectType: 'user', subjectId: user.id },
      trx
    )
  })
}
