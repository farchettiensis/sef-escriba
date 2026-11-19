import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('segments', (table) => {
      table.uuid('id').primary().defaultTo(this.raw('gen_random_uuid()'))
      table
        .uuid('message_id')
        .notNullable()
        .references('id')
        .inTable('messages')
        .onDelete('CASCADE')
      table.integer('position').notNullable()
      table.integer('start_ms').notNullable()
      table.integer('end_ms').notNullable()
      table.text('text').notNullable()
      table.double('confidence').nullable()
      table.unique(['message_id', 'position'])
    })
    this.schema.raw(`ALTER TABLE segments
      ADD CONSTRAINT segments_position_check CHECK (position >= 0),
      ADD CONSTRAINT segments_time_check CHECK (start_ms >= 0 AND end_ms >= start_ms),
      ADD CONSTRAINT segments_confidence_check CHECK (confidence >= 0 AND confidence <= 1)`)
  }
  async down() {
    this.schema.dropTable('segments')
  }
}
