import vine from '@vinejs/vine'
import { INVITATION_ROLES } from '#models/invitation'

/** Convite criado pelo admin. Papel admin não existe aqui: só pelo comando. */
export const invitationValidator = vine.create({
  email: vine.string().trim().email().maxLength(254),
  role: vine.enum(INVITATION_ROLES),
})
