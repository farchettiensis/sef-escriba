import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'users'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.uuid('id').primary().defaultTo(this.raw('gen_random_uuid()'))
      /* Normalizado por normalizeEmail (#domain/email). */
      table.text('email').notNullable().unique()
      table.text('name').nullable()
      table.text('avatar_url').nullable()
      /* Nulo enquanto o usuário é pré-autorizado (admin criado pelo comando). */
      table.text('google_id').nullable().unique()
      table.text('role').notNullable()
      table.timestamp('disabled_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).notNullable()
    })
    this.schema.raw(
      `ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'revisor', 'leitor'))`
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
