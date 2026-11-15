import { BaseCommand, args, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * Torna alguém admin, ou tira o papel.
 *
 *   node ace admin maria@example.com
 *   node ace admin maria@example.com --revoke
 *
 * Um comando e não um botão no painel, e esse é o desenho: um admin convida,
 * muda papéis e desativa pessoas, mas não cria outro admin. Uma sessão de admin
 * roubada não consegue deixar para si uma porta de volta. Promover exige um
 * shell no servidor.
 *
 * Se o e-mail ainda não existe, cria um usuário pré-autorizado (sem google_id).
 * O primeiro login com Google nesse e-mail vincula a conta.
 */
export default class Admin extends BaseCommand {
  static override commandName = 'admin'
  static override description = 'Concede ou revoga o papel de admin'
  static override options: CommandOptions = { startApp: true }

  @args.string({ description: 'E-mail da pessoa' })
  declare email: string

  @flags.boolean({ description: 'Revoga o papel (vira revisor)' })
  declare revoke: boolean

  override async run() {
    const { default: User } = await import('#models/user')
    const { default: db } = await import('@adonisjs/lucid/services/db')
    const { normalizeEmail } = await import('#domain/email')
    const { audit } = await import('#services/audit')

    const email = normalizeEmail(this.email)
    const existing = await User.findBy('email', email)

    if (this.revoke) {
      if (existing === null || existing.role !== 'admin') {
        this.logger.error(`${email} não é admin; nada mudou`)
        this.exitCode = 1
        return
      }
      await db.transaction(async (trx) => {
        existing.useTransaction(trx)
        existing.role = 'revisor'
        await existing.save()
        await audit({ action: 'admin_revoked', subjectType: 'user', subjectId: existing.id }, trx)
      })
      this.logger.success(`${email} deixou de ser admin e agora é revisor`)
      return
    }

    await db.transaction(async (trx) => {
      const user = existing ?? new User()
      user.useTransaction(trx)
      user.email = email
      user.role = 'admin'
      await user.save()
      await audit(
        {
          action: 'admin_granted',
          subjectType: 'user',
          subjectId: user.id,
          data: { created: existing === null },
        },
        trx
      )
    })

    this.logger.success(
      existing === null
        ? `${email} pré-autorizado como admin; o primeiro login com Google nesse e-mail vincula a conta`
        : `${email} agora é admin`
    )
  }
}
