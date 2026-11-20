import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import Invitation from '#models/invitation'
import {
  createInvitation,
  InvitationNotChangeable,
  reissueInvitation,
} from '#services/invitation_service'
import { resolveSignIn, type GoogleProfile } from '#services/sign_in_service'
import { removeUserData, UserNotDisabled } from '#services/user_data_removal'
import { makeAdmin, makeUser } from '#tests/helpers'

const MARIA: GoogleProfile = {
  id: 'google-maria',
  email: 'maria@gmail.com',
  emailVerified: true,
  name: 'Maria Silva',
  avatarUrl: 'https://example.com/maria.png',
}

/** Maria entra por convite e depois é desativada: o caminho real até a remoção. */
async function invitedThenDisabled() {
  const admin = await makeAdmin()
  const { invitation, link } = await createInvitation({
    email: 'maria@gmail.com',
    role: 'revisor',
    invitedBy: admin,
  })
  const token = link.split('/convite/')[1]
  const result = await resolveSignIn(MARIA, token)
  if (!result.ok) throw new Error(`convite não aceito: ${result.reason}`)
  const maria = result.user
  maria.disabledAt = DateTime.now()
  await maria.save()
  return { admin, maria, invitation, token }
}

test.group('remover os dados de uma pessoa: serviço', () => {
  test('apaga e-mail, nome, foto e vínculo Google; o nome vira "pessoa removida"', async ({
    assert,
  }) => {
    const { admin, maria } = await invitedThenDisabled()

    await removeUserData(maria.id, admin)

    const row = await db.from('users').where('id', maria.id).firstOrFail()
    assert.equal(row.name, 'pessoa removida')
    assert.notInclude(row.email, 'maria')
    assert.notInclude(row.email, '@')
    assert.isNull(row.avatar_url)
    assert.isNull(row.google_id)
    assert.equal(row.role, 'revisor')
    assert.isNotNull(row.disabled_at)
  })

  test('os convites dela perdem o e-mail, e um pendente é revogado', async ({ assert }) => {
    const { admin, maria, invitation } = await invitedThenDisabled()
    /* Um convite pendente esquecido para o mesmo endereço. */
    const stray = await Invitation.create({
      email: 'maria@gmail.com',
      role: 'leitor',
      tokenHash: 'hash-pendente',
      invitedBy: admin.id,
      expiresAt: DateTime.now().plus({ days: 7 }),
    })

    await removeUserData(maria.id, admin)

    const rows = await db.from('invitations').whereIn('id', [invitation.id, stray.id])
    assert.lengthOf(rows, 2)
    for (const row of rows) assert.notInclude(row.email, 'maria')
    const pending = rows.find((row) => row.id === stray.id)!
    assert.isNotNull(pending.revoked_at)
    assert.notExists(await db.from('invitations').where('email', 'maria@gmail.com').first())
  })

  test('a auditoria dos convites dela fica sem o e-mail', async ({ assert }) => {
    const { admin, maria, invitation } = await invitedThenDisabled()

    await removeUserData(maria.id, admin)

    const created = await db
      .from('audit_events')
      .where({ action: 'invitation_created', subject_id: invitation.id })
      .firstOrFail()
    assert.deepEqual(created.data, { role: 'revisor' })
    const all = await db.from('audit_events').select('data')
    assert.notInclude(JSON.stringify(all), 'maria')
  })

  test('audita user.data_removed sem dado pessoal', async ({ assert }) => {
    const { admin, maria } = await invitedThenDisabled()

    await removeUserData(maria.id, admin)

    const event = await db.from('audit_events').where('action', 'user.data_removed').firstOrFail()
    assert.equal(event.actor_id, admin.id)
    assert.equal(event.subject_type, 'user')
    assert.equal(event.subject_id, maria.id)
    assert.deepEqual(event.data, {})
  })

  test('a auditoria entra na mesma transação: se falhar, nada é apagado', async ({ assert }) => {
    const { admin, maria } = await invitedThenDisabled()
    await db.rawQuery(
      `ALTER TABLE audit_events ADD CONSTRAINT teste_sem_remocao CHECK (action <> 'user.data_removed')`
    )
    try {
      await assert.rejects(() => removeUserData(maria.id, admin))
    } finally {
      await db.rawQuery('ALTER TABLE audit_events DROP CONSTRAINT teste_sem_remocao')
    }

    const row = await db.from('users').where('id', maria.id).firstOrFail()
    assert.equal(row.email, 'maria@gmail.com')
    assert.equal(row.google_id, 'google-maria')
    assert.exists(await db.from('invitations').where('email', 'maria@gmail.com').first())
  })

  test('só para pessoa desativada', async ({ assert }) => {
    const admin = await makeAdmin()
    const active = await makeUser({ email: 'maria@gmail.com', googleId: 'google-maria' })

    await assert.rejects(() => removeUserData(active.id, admin), UserNotDisabled)

    await active.refresh()
    assert.equal(active.email, 'maria@gmail.com')
    assert.notExists(await db.from('audit_events').where('action', 'user.data_removed').first())
  })

  test('remover de novo não faz nada nem audita outra vez', async ({ assert }) => {
    const { admin, maria } = await invitedThenDisabled()

    await removeUserData(maria.id, admin)
    await removeUserData(maria.id, admin)

    const events = await db.from('audit_events').where('action', 'user.data_removed')
    assert.lengthOf(events, 1)
  })
})

test.group('remover os dados de uma pessoa: a conta Google não volta sozinha', () => {
  test('sem convite, a mesma conta Google é recusada', async ({ assert }) => {
    const { admin, maria } = await invitedThenDisabled()
    await removeUserData(maria.id, admin)

    const result = await resolveSignIn(MARIA, null)

    assert.deepEqual(result, { ok: false, reason: 'not_invited' })
  })

  test('o convite antigo não a traz de volta', async ({ assert }) => {
    const { admin, maria, token } = await invitedThenDisabled()
    await removeUserData(maria.id, admin)

    const result = await resolveSignIn(MARIA, token)

    assert.isFalse(result.ok)
    const row = await db.from('users').where('id', maria.id).firstOrFail()
    assert.isNull(row.google_id)
  })

  test('um convite pendente de antes da remoção também não', async ({ assert }) => {
    const admin = await makeAdmin()
    const maria = await makeUser({
      email: 'maria@gmail.com',
      googleId: null,
      disabledAt: DateTime.now(),
    })
    const { invitation, link } = await createInvitation({
      email: 'outra@gmail.com',
      role: 'leitor',
      invitedBy: admin,
    })
    /* O pendente nasceu antes da desativação, para o e-mail dela. */
    await db.from('invitations').where('id', invitation.id).update({ email: 'maria@gmail.com' })
    await removeUserData(maria.id, admin)

    const result = await resolveSignIn(MARIA, link.split('/convite/')[1])

    assert.isFalse(result.ok)
    assert.notExists(await User.query().where('google_id', 'google-maria').first())
  })

  test('com um convite novo, entra como uma pessoa nova', async ({ assert }) => {
    const { admin, maria } = await invitedThenDisabled()
    await removeUserData(maria.id, admin)

    const { link } = await createInvitation({
      email: 'maria@gmail.com',
      role: 'leitor',
      invitedBy: admin,
    })
    const result = await resolveSignIn(MARIA, link.split('/convite/')[1])

    assert.isTrue(result.ok)
    if (!result.ok) return
    assert.notEqual(result.user.id, maria.id)
    assert.equal(result.user.role, 'leitor')
    const removed = await db.from('users').where('id', maria.id).firstOrFail()
    assert.equal(removed.name, 'pessoa removida')
  })

  test('um convite dela não se reemite depois da remoção', async ({ assert }) => {
    const admin = await makeAdmin()
    const maria = await makeUser({ email: 'maria@gmail.com', disabledAt: DateTime.now() })
    const stray = await Invitation.create({
      email: 'maria@gmail.com',
      role: 'leitor',
      tokenHash: 'hash-pendente',
      invitedBy: admin.id,
      expiresAt: DateTime.now().plus({ days: 7 }),
    })
    await removeUserData(maria.id, admin)

    await assert.rejects(() => reissueInvitation(stray.id, admin), InvitationNotChangeable)
  })
})
