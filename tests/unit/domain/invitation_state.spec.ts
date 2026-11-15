import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import { invitationState } from '#domain/invitation_state'

const now = DateTime.fromISO('2026-11-15T12:00:00Z')
const future = now.plus({ days: 3 })
const past = now.minus({ days: 1 })

test.group('invitationState', () => {
  test('pendente quando não foi aceito, revogado nem expirou', ({ assert }) => {
    assert.equal(
      invitationState({ acceptedAt: null, revokedAt: null, expiresAt: future }, now),
      'pending'
    )
  })

  test('aceito', ({ assert }) => {
    assert.equal(
      invitationState({ acceptedAt: past, revokedAt: null, expiresAt: future }, now),
      'accepted'
    )
  })

  test('revogado', ({ assert }) => {
    assert.equal(
      invitationState({ acceptedAt: null, revokedAt: past, expiresAt: future }, now),
      'revoked'
    )
  })

  test('expirado', ({ assert }) => {
    assert.equal(
      invitationState({ acceptedAt: null, revokedAt: null, expiresAt: past }, now),
      'expired'
    )
  })

  test('expira exatamente no instante de expiresAt', ({ assert }) => {
    assert.equal(
      invitationState({ acceptedAt: null, revokedAt: null, expiresAt: now }, now),
      'expired'
    )
  })

  test('aceito e expirado é aceito', ({ assert }) => {
    assert.equal(
      invitationState({ acceptedAt: past, revokedAt: null, expiresAt: past }, now),
      'accepted'
    )
  })

  test('revogado e expirado é revogado', ({ assert }) => {
    assert.equal(
      invitationState({ acceptedAt: null, revokedAt: past, expiresAt: past }, now),
      'revoked'
    )
  })
})
