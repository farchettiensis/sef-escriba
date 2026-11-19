import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import { BaseModel, beforeCreate, column } from '@adonisjs/lucid/orm'

export default class Meeting extends BaseModel {
  @column({ isPrimary: true })
  declare id: string

  @column()
  declare notes: string | null

  @column.date()
  declare heldOn: DateTime

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @beforeCreate()
  static assignId(record: Meeting) {
    record.id ??= randomUUID()
  }
}
