import vine from '@vinejs/vine'
import { INVITATION_ROLES } from '#models/invitation'

/** Papel definido pelo admin na interface. Admin só pelo comando no servidor. */
export const userRoleValidator = vine.create({
  role: vine.enum(INVITATION_ROLES),
})
