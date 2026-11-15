import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import { BaseModel, beforeCreate, column } from '@adonisjs/lucid/orm'

export type InvitationRole = 'revisor' | 'leitor'

export const INVITATION_ROLES: readonly InvitationRole[] = ['revisor', 'leitor']

export default class Invitation extends BaseModel {
  @column({ isPrimary: true })
  declare id: string

  @column()
  declare email: string

  @column()
  declare role: InvitationRole

  @column({ serializeAs: null })
  declare tokenHash: string

  @column()
  declare invitedBy: string

  @column()
  declare acceptedBy: string | null

  @column.dateTime()
  declare acceptedAt: DateTime | null

  @column.dateTime()
  declare revokedAt: DateTime | null

  @column.dateTime()
  declare expiresAt: DateTime

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @beforeCreate()
  static assignId(invitation: Invitation) {
    invitation.id ??= randomUUID()
  }
}
