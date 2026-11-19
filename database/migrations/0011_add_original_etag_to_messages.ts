import { BaseSchema } from '@adonisjs/lucid/schema'

/*
 * O ETag do original na confirmação do envio. O worker só baixa o objeto se
 * ele ainda tiver este ETag: uma URL de PUT ainda válida não troca o áudio
 * depois de confirmado (C15).
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('messages', (table) => {
      table.text('original_etag').nullable()
    })
  }

  async down() {
    this.schema.alterTable('messages', (table) => {
      table.dropColumn('original_etag')
    })
  }
}
