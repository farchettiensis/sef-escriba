import { randomUUID } from 'node:crypto'
import { BaseModel, beforeCreate, column } from '@adonisjs/lucid/orm'

export default class Segment extends BaseModel {
  @column({ isPrimary: true })
  declare id: string

  @column()
  declare messageId: string

  @column()
  declare position: number

  @column()
  declare startMs: number

  @column()
  declare endMs: number

  @column()
  declare text: string

  @column()
  declare confidence: number | null

  @beforeCreate()
  static assignId(record: Segment) {
    record.id ??= randomUUID()
  }
}
