import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import env from '#start/env'
import { hashToken } from '#domain/tokens'
import { invitationValidator } from '#validators/invitation'
import {
  AlreadyAUser,
  UserDisabled,
  createInvitation,
  findInvitationByToken,
  listInvitations,
  reissueInvitation,
  revokeInvitation,
} from '#services/invitation_service'
import { makeAdmin, makeUser } from '#tests/helpers'

function tokenFrom(link: string) {
  return link.split('/convite/')[1]
}

async function stateOf(token: string) {
  const found = await findInvitationByToken(token)
  return found?.state
}

test.group('invitation_service', () => {
  test('createInvitation guarda só o hash e devolve link com o token', async ({ assert }) => {
    const admin = await makeAdmin()

    const { invitation, link } = await createInvitation({
      email: ' Maria@Example.com ',
      role: 'revisor',
      invitedBy: admin,
    })

    assert.isTrue(link.startsWith(`${env.get('APP_URL')}/convite/`))
    const token = tokenFrom(link)
    assert.match(token, /^[A-Za-z0-9_-]{43}$/)

    const row = await db.from('invitations').where('id', invitation.id).firstOrFail()
    assert.equal(row.token_hash, hashToken(token))
    assert.notInclude(JSON.stringify(row), token)
    assert.equal(row.email, 'maria@example.com')
    assert.equal(row.role, 'revisor')
    assert.equal(row.invited_by, admin.id)

    const expected = DateTime.now().plus({ days: 7 })
    const expiresAt = DateTime.fromJSDate(row.expires_at)
    assert.isBelow(Math.abs(expiresAt.diff(expected).as('minutes')), 1)

    const audit = await db.from('audit_events').where('action', 'invitation_created').firstOrFail()
    assert.equal(audit.actor_id, admin.id)
    assert.equal(audit.subject_id, invitation.id)
  })

  test('createInvitation com role "admin" é rejeitado pelo validator', async ({ assert }) => {
    await assert.rejects(() =>
      invitationValidator.validate({ email: 'maria@example.com', role: 'admin' })
    )
    assert.lengthOf(await db.from('invitations').select('id'), 0)
  })

  test('createInvitation recusa papel admin mesmo sem passar pelo validator', async ({
    assert,
  }) => {
    const admin = await makeAdmin()
    await assert.rejects(() =>
      createInvitation({ email: 'maria@example.com', role: 'admin' as 'leitor', invitedBy: admin })
    )
    assert.lengthOf(await db.from('invitations').select('id'), 0)
  })

  test('validator aceita revisor e leitor e recusa e-mail inválido', async ({ assert }) => {
    const ok = await invitationValidator.validate({ email: 'maria@example.com', role: 'leitor' })
    assert.equal(ok.role, 'leitor')
    await assert.rejects(() =>
      invitationValidator.validate({ email: 'não-é-email', role: 'leitor' })
    )
  })

  test('createInvitation para e-mail de usuário ativo lança AlreadyAUser', async ({ assert }) => {
    const admin = await makeAdmin()
    await makeUser({ email: 'maria@example.com', googleId: 'g-maria' })

    await assert.rejects(
      () => createInvitation({ email: 'MARIA@example.com', role: 'leitor', invitedBy: admin }),
      AlreadyAUser
    )
    assert.lengthOf(await db.from('invitations').select('id'), 0)
  })

  test('createInvitation para usuário desativado lança UserDisabled', async ({ assert }) => {
    const admin = await makeAdmin()
    await makeUser({ email: 'maria@example.com', disabledAt: DateTime.now() })

    await assert.rejects(
      () => createInvitation({ email: 'maria@example.com', role: 'leitor', invitedBy: admin }),
      UserDisabled
    )
    assert.lengthOf(await db.from('invitations').select('id'), 0)
  })

  test('reissueInvitation revoga o antigo e o token antigo deixa de valer', async ({ assert }) => {
    const admin = await makeAdmin()
    const first = await createInvitation({
      email: 'maria@example.com',
      role: 'leitor',
      invitedBy: admin,
    })

    const second = await reissueInvitation(first.invitation.id, admin)

    const old = await findInvitationByToken(tokenFrom(first.link))
    assert.equal(old?.state, 'revoked')
    const fresh = await findInvitationByToken(tokenFrom(second.link))
    assert.equal(fresh?.state, 'pending')
    assert.equal(fresh?.invitation.email, 'maria@example.com')
    assert.equal(fresh?.invitation.role, 'leitor')
    assert.notEqual(second.invitation.id, first.invitation.id)
    assert.exists(await db.from('audit_events').where('action', 'invitation_reissued').first())
  })

  test('revokeInvitation marca revogado e audita', async ({ assert }) => {
    const admin = await makeAdmin()
    const { invitation, link } = await createInvitation({
      email: 'maria@example.com',
      role: 'leitor',
      invitedBy: admin,
    })

    await revokeInvitation(invitation.id, admin)

    assert.equal(await stateOf(tokenFrom(link)), 'revoked')
    assert.exists(await db.from('audit_events').where('action', 'invitation_revoked').first())
  })

  test('findInvitationByToken devolve null para token desconhecido', async ({ assert }) => {
    assert.isNull(await findInvitationByToken('desconhecido'))
  })

  test('listInvitations devolve todos com o estado calculado, mais recentes primeiro', async ({
    assert,
  }) => {
    const admin = await makeAdmin()
    const a = await createInvitation({ email: 'a@example.com', role: 'leitor', invitedBy: admin })
    await db
      .from('invitations')
      .where('id', a.invitation.id)
      .update({ created_at: DateTime.now().minus({ hours: 1 }).toSQL() })
    await createInvitation({ email: 'b@example.com', role: 'revisor', invitedBy: admin })
    await revokeInvitation(a.invitation.id, admin)

    const list = await listInvitations()

    assert.deepEqual(
      list.map((item) => [item.invitation.email, item.state]),
      [
        ['b@example.com', 'pending'],
        ['a@example.com', 'revoked'],
      ]
    )
  })
})
