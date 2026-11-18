import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import { createInvitation, findInvitationByToken } from '#services/invitation_service'
import { resolveSignIn, type GoogleProfile } from '#services/sign_in_service'
import { makeAdmin, makeUser } from '#tests/helpers'

function profile(overrides: Partial<GoogleProfile> = {}): GoogleProfile {
  return {
    id: 'google-maria',
    email: 'maria@gmail.com',
    emailVerified: true,
    name: 'Maria Silva',
    avatarUrl: 'https://example.com/maria.png',
    ...overrides,
  }
}

async function invite(email = 'maria@gmail.com', role: 'revisor' | 'leitor' = 'revisor') {
  const admin = await makeAdmin()
  const { invitation, link } = await createInvitation({ email, role, invitedBy: admin })
  return { invitation, token: link.split('/convite/')[1], admin }
}

async function userCount() {
  const row = await db.from('users').count('* as n').firstOrFail()
  return Number(row.n)
}

async function stateOf(token: string) {
  const found = await findInvitationByToken(token)
  return found?.state
}

test.group('resolveSignIn com convite', () => {
  test('convite válido cria o usuário com o papel do convite e marca o convite aceito', async ({
    assert,
  }) => {
    const { token, invitation } = await invite()

    const result = await resolveSignIn(profile(), token)

    assert.isTrue(result.ok)
    if (!result.ok) return
    assert.equal(result.user.email, 'maria@gmail.com')
    assert.equal(result.user.role, 'revisor')
    assert.equal(result.user.googleId, 'google-maria')
    assert.equal(result.user.name, 'Maria Silva')
    assert.equal(result.user.avatarUrl, 'https://example.com/maria.png')

    const row = await db.from('invitations').where('id', invitation.id).firstOrFail()
    assert.isNotNull(row.accepted_at)
    assert.equal(row.accepted_by, result.user.id)
    assert.exists(await db.from('audit_events').where('action', 'invitation_accepted').first())
    const signedIn = await db.from('audit_events').where('action', 'signed_in').first()
    assert.equal(signedIn?.actor_id, result.user.id)
  })

  test('aceita convite com e-mail em maiúsculas diferentes', async ({ assert }) => {
    const { token } = await invite('maria@gmail.com')

    const result = await resolveSignIn(profile({ email: 'Maria@Gmail.com' }), token)

    assert.isTrue(result.ok)
    if (result.ok) assert.equal(result.user.email, 'maria@gmail.com')
  })

  test('convite usado de novo → invitation_invalid e nenhum usuário novo', async ({ assert }) => {
    const { token } = await invite()
    await resolveSignIn(profile(), token)
    const before = await userCount()

    const result = await resolveSignIn(profile({ id: 'outra-conta' }), token)

    assert.deepEqual(result, { ok: false, reason: 'invitation_invalid' })
    assert.equal(await userCount(), before)
  })

  test('convite revogado → invitation_invalid', async ({ assert }) => {
    const { token, invitation } = await invite()
    await db
      .from('invitations')
      .where('id', invitation.id)
      .update({ revoked_at: DateTime.now().toSQL() })
    const before = await userCount()

    assert.deepEqual(await resolveSignIn(profile(), token), {
      ok: false,
      reason: 'invitation_invalid',
    })
    assert.equal(await userCount(), before)
  })

  test('convite expirado → invitation_invalid', async ({ assert }) => {
    const { token, invitation } = await invite()
    await db
      .from('invitations')
      .where('id', invitation.id)
      .update({ expires_at: DateTime.now().minus({ minutes: 1 }).toSQL() })
    const before = await userCount()

    assert.deepEqual(await resolveSignIn(profile(), token), {
      ok: false,
      reason: 'invitation_invalid',
    })
    assert.equal(await userCount(), before)
  })

  test('token desconhecido → invitation_invalid', async ({ assert }) => {
    assert.deepEqual(await resolveSignIn(profile(), 'nao-existe'), {
      ok: false,
      reason: 'invitation_invalid',
    })
  })

  test('e-mail diferente do convite → invitation_email_mismatch, convite continua pending', async ({
    assert,
  }) => {
    const { token } = await invite('maria@gmail.com')
    const before = await userCount()

    const result = await resolveSignIn(profile({ email: 'outra@gmail.com' }), token)

    assert.deepEqual(result, { ok: false, reason: 'invitation_email_mismatch' })
    assert.equal(await stateOf(token), 'pending')
    assert.equal(await userCount(), before)
  })

  test('email_verified false → email_not_verified mesmo com convite válido', async ({ assert }) => {
    const { token } = await invite()

    const result = await resolveSignIn(profile({ emailVerified: false }), token)

    assert.deepEqual(result, { ok: false, reason: 'email_not_verified' })
    assert.equal(await stateOf(token), 'pending')
  })

  test('convite para e-mail de admin pré-autorizado não o rebaixa', async ({ assert }) => {
    await makeUser({ email: 'maria@gmail.com', role: 'admin', googleId: null })
    const { token } = await invite('maria@gmail.com', 'leitor')

    const result = await resolveSignIn(profile(), token)

    assert.isTrue(result.ok)
    if (!result.ok) return
    assert.equal(result.user.role, 'admin')
    assert.equal(result.user.googleId, 'google-maria')
    assert.equal(
      await db
        .from('users')
        .where('email', 'maria@gmail.com')
        .count('* as n')
        .firstOrFail()
        .then((r) => Number(r.n)),
      1
    )
  })

  test('aceitar um convite revoga os outros pendentes do mesmo e-mail', async ({ assert }) => {
    const first = await invite('maria@gmail.com', 'revisor')
    const second = await createInvitation({
      email: 'maria@gmail.com',
      role: 'leitor',
      invitedBy: first.admin,
    })
    const secondToken = second.link.split('/convite/')[1]

    const accepted = await resolveSignIn(profile(), secondToken)
    assert.isTrue(accepted.ok)
    assert.equal(await stateOf(first.token), 'revoked')

    assert.deepEqual(await resolveSignIn(profile(), first.token), {
      ok: false,
      reason: 'invitation_invalid',
    })
    const row = await db.from('users').where('email', 'maria@gmail.com').firstOrFail()
    assert.equal(row.role, 'leitor')
  })

  test('convite pendente não muda o papel de quem já tem conta Google vinculada', async ({
    assert,
  }) => {
    const { token } = await invite('maria@gmail.com', 'revisor')
    await makeUser({ email: 'maria@gmail.com', googleId: 'google-maria', role: 'leitor' })

    assert.deepEqual(await resolveSignIn(profile(), token), {
      ok: false,
      reason: 'invitation_invalid',
    })
    const row = await db.from('users').where('email', 'maria@gmail.com').firstOrFail()
    assert.equal(row.role, 'leitor')
  })

  test('usuário desativado com convite → disabled e convite continua pending', async ({
    assert,
  }) => {
    const { token } = await invite('maria@gmail.com')
    await makeUser({ email: 'maria@gmail.com', disabledAt: DateTime.now() })

    assert.deepEqual(await resolveSignIn(profile(), token), { ok: false, reason: 'disabled' })
    assert.equal(await stateOf(token), 'pending')
  })
})

test.group('resolveSignIn sem convite', () => {
  test('sem convite e sem usuário → not_invited', async ({ assert }) => {
    assert.deepEqual(await resolveSignIn(profile(), null), { ok: false, reason: 'not_invited' })
    assert.equal(await userCount(), 0)
  })

  test('email_verified false → email_not_verified', async ({ assert }) => {
    await makeUser({ email: 'maria@gmail.com', googleId: 'google-maria' })
    assert.deepEqual(await resolveSignIn(profile({ emailVerified: false }), null), {
      ok: false,
      reason: 'email_not_verified',
    })
  })

  test('usuário desativado → disabled', async ({ assert }) => {
    await makeUser({
      email: 'maria@gmail.com',
      googleId: 'google-maria',
      disabledAt: DateTime.now(),
    })
    assert.deepEqual(await resolveSignIn(profile(), null), { ok: false, reason: 'disabled' })
  })

  test('admin pré-autorizado entra e ganha google_id', async ({ assert }) => {
    const admin = await makeUser({ email: 'maria@gmail.com', role: 'admin', googleId: null })

    const result = await resolveSignIn(profile({ email: 'MARIA@gmail.com' }), null)

    assert.isTrue(result.ok)
    await admin.refresh()
    assert.equal(admin.googleId, 'google-maria')
    assert.equal(admin.role, 'admin')
    assert.equal(admin.avatarUrl, 'https://example.com/maria.png')
    assert.exists(await db.from('audit_events').where('action', 'signed_in').first())
  })

  test('usuário existente entra pelo google_id e atualiza o avatar sem trocar o nome escolhido', async ({
    assert,
  }) => {
    const user = await makeUser({
      email: 'maria@gmail.com',
      googleId: 'google-maria',
      name: 'Irmã Maria',
    })

    const result = await resolveSignIn(
      profile({ name: 'Maria S.', avatarUrl: 'https://example.com/novo.png' }),
      null
    )

    assert.isTrue(result.ok)
    await user.refresh()
    assert.equal(user.name, 'Irmã Maria')
    assert.equal(user.avatarUrl, 'https://example.com/novo.png')
  })

  test('mesmo e-mail mas outra conta Google → not_invited', async ({ assert }) => {
    await makeUser({ email: 'maria@gmail.com', googleId: 'google-maria' })
    assert.deepEqual(await resolveSignIn(profile({ id: 'outra-conta' }), null), {
      ok: false,
      reason: 'not_invited',
    })
  })
})
