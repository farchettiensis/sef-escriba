import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('engine_transcripts', (table) => {
      table.uuid('id').primary().defaultTo(this.raw('gen_random_uuid()'))
      table
        .uuid('message_id')
        .notNullable()
        .references('id')
        .inTable('messages')
        .onDelete('CASCADE')
      table.text('engine').notNullable()
      table.jsonb('payload').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.unique(['message_id', 'engine'])
    })
    this.schema.raw(
      `ALTER TABLE engine_transcripts ADD CONSTRAINT engine_transcripts_engine_check CHECK (engine IN ('groq-whisper-large-v3'))`
    )
    this.schema
      .raw(`CREATE FUNCTION reject_transcript_update() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Transcrição de motor é imutável'; END; $$`)
    this.schema.raw(`CREATE TRIGGER engine_transcripts_immutable BEFORE UPDATE ON engine_transcripts
      FOR EACH ROW EXECUTE FUNCTION reject_transcript_update()`)
  }
  async down() {
    this.schema.dropTable('engine_transcripts')
    this.schema.raw('DROP FUNCTION reject_transcript_update()')
  }
}
