import { BaseSchema } from '@adonisjs/lucid/schema'

/*
 * A espera pela cota do dia da Groq (#41). A mensagem continua em
 * `processando`: o grafo de status e a restrição do banco não mudam.
 *
 *   - `quota_wait_until`: quando a varredura pode pôr a mensagem de volta na
 *     fila da transcrição. Nula fora da espera.
 *   - `quota_wait_since`: quando a primeira espera começou. Fica entre uma
 *     volta à fila e outra, para o teto de 3 dias contar a espera inteira.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('messages', (table) => {
      table.timestamp('quota_wait_until', { useTz: true }).nullable()
      table.timestamp('quota_wait_since', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.alterTable('messages', (table) => {
      table.dropColumn('quota_wait_until')
      table.dropColumn('quota_wait_since')
    })
  }
}
