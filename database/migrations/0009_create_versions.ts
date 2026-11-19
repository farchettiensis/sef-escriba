import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('versions', (table) => {
      table.uuid('id').primary().defaultTo(this.raw('gen_random_uuid()'))
      table
        .uuid('message_id')
        .notNullable()
        .references('id')
        .inTable('messages')
        .onDelete('CASCADE')
      table.integer('number').notNullable()
      table.jsonb('segments').notNullable()
      table.uuid('author_id').notNullable().references('id').inTable('users')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.unique(['message_id', 'number'])
      table.unique(['message_id', 'id'])
    })
    this.schema.raw(`ALTER TABLE versions ADD CONSTRAINT versions_number_check CHECK (number > 0),
      ADD CONSTRAINT versions_segments_check CHECK (jsonb_typeof(segments) = 'array')`)
    // Uma mensagem não pode apontar para a versão de outra.
    this.schema.raw(`ALTER TABLE messages ADD CONSTRAINT messages_approved_version_fk
      FOREIGN KEY (id, approved_version_id) REFERENCES versions (message_id, id)`)
    this.schema.raw(`CREATE FUNCTION reject_version_update() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Versão é imutável'; END; $$`)
    this.schema.raw(`CREATE TRIGGER versions_immutable BEFORE UPDATE ON versions
      FOR EACH ROW EXECUTE FUNCTION reject_version_update()`)
    // Histórico só sai junto com a mensagem: a cascata roda depois de a mensagem sumir.
    this.schema.raw(`CREATE FUNCTION reject_version_delete() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF EXISTS (SELECT 1 FROM messages WHERE id = OLD.message_id) THEN
          RAISE EXCEPTION 'Versão só sai com a mensagem';
        END IF;
        RETURN OLD;
      END; $$`)
    this.schema.raw(`CREATE TRIGGER versions_delete_with_message BEFORE DELETE ON versions
      FOR EACH ROW EXECUTE FUNCTION reject_version_delete()`)
  }
  async down() {
    this.schema.raw('ALTER TABLE messages DROP CONSTRAINT messages_approved_version_fk')
    this.schema.dropTable('versions')
    this.schema.raw('DROP FUNCTION reject_version_update()')
    this.schema.raw('DROP FUNCTION reject_version_delete()')
  }
}
