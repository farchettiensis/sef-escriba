import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('messages', (table) => {
      table.uuid('id').primary().defaultTo(this.raw('gen_random_uuid()'))
      table.uuid('meeting_id').notNullable().references('id').inTable('meetings').index()
      table.text('title').notNullable()
      table.text('status').notNullable().defaultTo('enviando').index()
      table.text('failure_reason').nullable()
      table.text('original_key').notNullable().unique()
      table.text('original_filename').notNullable()
      table.text('content_type').notNullable()
      // Até 100 MB; integer evita a conversão de bigint para string do driver pg.
      table.integer('size_bytes').notNullable()
      table.integer('duration_ms').nullable()
      table.text('converted_key').nullable()
      table.integer('position').notNullable().defaultTo(0)
      table.uuid('uploaded_by').notNullable().references('id').inTable('users')
      table.uuid('approved_version_id').nullable()
      table.integer('draft_revision').notNullable().defaultTo(0)
      table.uuid('editing_by').nullable().references('id').inTable('users')
      table.timestamp('editing_since', { useTz: true }).nullable()
      table.timestamp('deleted_at', { useTz: true }).nullable().index()
      table.uuid('deleted_by').nullable().references('id').inTable('users')
      table.integer('attempts_today').notNullable().defaultTo(0)
      // Dia (America/Sao_Paulo) a que attempts_today se refere; outro dia zera a contagem (C22).
      table.date('attempts_on').nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).notNullable()
    })
    this.schema.raw(`ALTER TABLE messages
      ADD CONSTRAINT messages_status_check CHECK (status IN ('enviando', 'enviada', 'processando', 'pronta', 'em_revisao', 'aprovada', 'falhou')),
      ADD CONSTRAINT messages_counters_check CHECK (size_bytes >= 0 AND duration_ms >= 0 AND position >= 0 AND draft_revision >= 0 AND attempts_today >= 0),
      ADD CONSTRAINT messages_approval_check CHECK (status <> 'aprovada' OR approved_version_id IS NOT NULL),
      ADD CONSTRAINT messages_attempts_check CHECK (attempts_today = 0 OR attempts_on IS NOT NULL)`)
  }
  async down() {
    this.schema.dropTable('messages')
  }
}
