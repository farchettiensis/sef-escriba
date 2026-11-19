import { BaseSchema } from '@adonisjs/lucid/schema'
import { KnexQueueSchemaService } from '@adonisjs/queue/drivers/knex_adapter'

/* As tabelas da fila no próprio Postgres (ADR 0005), como o @adonisjs/queue as cria. */
export default class extends BaseSchema {
  async up() {
    this.defer(async (db) => {
      const schema = new KnexQueueSchemaService(db.getWriteClient())
      await schema.createJobsTable()
      await schema.createSchedulesTable()
    })
  }

  async down() {
    this.defer(async (db) => {
      const schema = new KnexQueueSchemaService(db.getWriteClient())
      await schema.dropSchedulesTable()
      await schema.dropJobsTable()
    })
  }
}
