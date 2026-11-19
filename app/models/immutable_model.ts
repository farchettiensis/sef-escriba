import { BaseModel } from '@adonisjs/lucid/orm'

/** Snapshots só podem ser inseridos. O banco também recusa UPDATE por query direta. */
export default class ImmutableModel extends BaseModel {
  override async save(): Promise<this> {
    if (this.$isPersisted) throw new Error('Registro imutável')
    return super.save()
  }
}
