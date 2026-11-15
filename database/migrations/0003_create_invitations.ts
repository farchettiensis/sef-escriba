import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'invitations'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.uuid('id').primary().defaultTo(this.raw('gen_random_uuid()'))
      /* Normalizado. Não é único: um e-mail pode ter convites revogados e um novo. */
      table.text('email').notNullable().index()
      table.text('role').notNullable()
      /* SHA-256 do token. O token em si nunca é gravado. */
      table.text('token_hash').notNullable().unique()
      table.uuid('invited_by').notNullable().references('id').inTable('users')
      table.uuid('accepted_by').nullable().references('id').inTable('users')
      table.timestamp('accepted_at', { useTz: true }).nullable()
      table.timestamp('revoked_at', { useTz: true }).nullable()
      table.timestamp('expires_at', { useTz: true }).notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
    })
    this.schema.raw(
      `ALTER TABLE invitations ADD CONSTRAINT invitations_role_check CHECK (role IN ('revisor', 'leitor'))`
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
