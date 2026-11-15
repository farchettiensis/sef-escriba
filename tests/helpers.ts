import { type DateTime } from 'luxon'
import User, { type Role } from '#models/user'

export async function makeUser(
  overrides: Partial<{
    email: string
    role: Role
    googleId: string | null
    name: string | null
    disabledAt: DateTime | null
  }> = {}
) {
  return User.create({
    email: 'pessoa@example.com',
    role: 'leitor',
    googleId: null,
    name: null,
    ...overrides,
  })
}

export async function makeAdmin(email = 'admin@example.com') {
  return makeUser({ email, role: 'admin', googleId: `google-${email}` })
}
