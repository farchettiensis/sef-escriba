import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import { beforeCreate, column } from '@adonisjs/lucid/orm'
import ImmutableModel from '#models/immutable_model'

export type VersionSegment = {
  position: number
  startMs: number
  endMs: number
  text: string
  confidence: number | null
}

export default class Version extends ImmutableModel {
  @column({ isPrimary: true })
  declare id: string

  @column()
  declare messageId: string

  @column()
  declare number: number

  @column({ prepare: (value: unknown) => JSON.stringify(value) })
  declare segments: VersionSegment[]

  @column()
  declare authorId: string

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @beforeCreate()
  static assignId(record: Version) {
    record.id ??= randomUUID()
  }
}
