import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import { BaseModel, beforeCreate, column } from '@adonisjs/lucid/orm'

export type Role = 'admin' | 'revisor' | 'leitor'

export const ROLES: readonly Role[] = ['admin', 'revisor', 'leitor']

export default class User extends BaseModel {
  @column({ isPrimary: true })
  declare id: string

  @column()
  declare email: string

  @column()
  declare name: string | null

  @column()
  declare avatarUrl: string | null

  @column()
  declare googleId: string | null

  @column()
  declare role: Role

  @column.dateTime()
  declare disabledAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  get isDisabled() {
    return this.disabledAt !== null && this.disabledAt !== undefined
  }

  @beforeCreate()
  static assignId(user: User) {
    user.id ??= randomUUID()
  }
}
