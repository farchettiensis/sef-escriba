import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import { BaseModel, beforeCreate, column } from '@adonisjs/lucid/orm'
import type { MessageStatus } from '#domain/message_status'

export default class Message extends BaseModel {
  @column({ isPrimary: true })
  declare id: string

  @column()
  declare meetingId: string

  @column()
  declare title: string

  @column()
  declare status: MessageStatus

  @column()
  declare failureReason: string | null

  @column()
  declare originalKey: string

  @column()
  declare originalFilename: string

  /** O ETag do original na confirmação; o worker só baixa esse (C15). */
  @column()
  declare originalEtag: string | null

  @column()
  declare contentType: string

  @column()
  declare sizeBytes: number

  @column()
  declare durationMs: number | null

  @column()
  declare convertedKey: string | null

  @column()
  declare position: number

  @column()
  declare uploadedBy: string

  @column()
  declare approvedVersionId: string | null

  @column()
  declare draftRevision: number

  @column()
  declare editingBy: string | null

  @column()
  declare deletedBy: string | null

  @column()
  declare attemptsToday: number

  @column.date()
  declare attemptsOn: DateTime | null

  @column.dateTime()
  declare editingSince: DateTime | null

  @column.dateTime()
  declare deletedAt: DateTime | null

  /** Aguardando a cota do dia da Groq até aqui (#41); nula fora da espera. */
  @column.dateTime()
  declare quotaWaitUntil: DateTime | null

  /** Quando a espera pela cota começou; o teto de 3 dias conta daqui. */
  @column.dateTime()
  declare quotaWaitSince: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @beforeCreate()
  static initialize(record: Message) {
    record.id ??= randomUUID()
    // INSERT do Lucid devolve só o id; defaults SQL não hidratam esta instância.
    record.status ??= 'enviando'
    record.position ??= 0
    record.draftRevision ??= 0
    record.attemptsToday ??= 0
  }
}
