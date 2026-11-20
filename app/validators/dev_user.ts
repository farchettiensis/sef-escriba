import vine from '@vinejs/vine'
import { INVITATION_ROLES } from '#models/invitation'

/** Pessoa de teste da entrada de desenvolvimento (ADR 0011). Admin, só pelo comando (C4). */
export const devUserValidator = vine.create({
  email: vine.string().trim().email().maxLength(254),
  papel: vine.enum(INVITATION_ROLES),
})
