import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import { errors as vineErrors } from '@vinejs/vine'
import User from '#models/user'
import { UUID } from '#domain/ids'
import { userRoleValidator } from '#validators/user_role'
import { audit } from '#services/audit'
import { dayMonth, fullDate } from '#services/format'

export default class UsersController {
  async index({ auth, view, session }: HttpContext) {
    const me = auth.getUserOrFail()
    const users = await User.query().orderByRaw("role = 'admin' desc").orderBy('created_at', 'asc')
    const lastSeen = await db
      .from('audit_events')
      .where('action', 'signed_in')
      .groupBy('actor_id')
      .select('actor_id')
      .max('created_at as at')
    const seen = new Map(lastSeen.map((row) => [row.actor_id, row.at as Date]))

    const rows = users.map((user) => {
      const at = seen.get(user.id)
      return {
        user,
        isMe: user.id === me.id,
        isAdmin: user.role === 'admin',
        disabledOn: user.disabledAt ? dayMonth(user.disabledAt) : null,
        lastSeen: at ? fullDate(DateTime.fromJSDate(at)) : user.googleId ? '' : 'Ainda não entrou',
      }
    })
    return view.render('pages/admin/usuarios', {
      rows,
      notice: session.flashMessages.get('aviso') ?? null,
    })
  }

  async updateRole(ctx: HttpContext) {
    const { auth, request, response, session } = ctx
    const target = await this.findEditable(ctx)

    let role
    try {
      ;({ role } = await userRoleValidator.validate({ role: request.input('role') }))
    } catch (error) {
      if (error instanceof vineErrors.E_VALIDATION_ERROR) {
        return response.status(422).send('Papel inválido. Use revisor ou leitor.')
      }
      throw error
    }

    const from = target.role
    if (from !== role) {
      await db.transaction(async (trx) => {
        target.useTransaction(trx)
        target.role = role
        await target.save()
        await audit(
          {
            action: 'role_changed',
            actorId: auth.getUserOrFail().id,
            subjectType: 'user',
            subjectId: target.id,
            data: { from, to: role },
          },
          trx
        )
      })
      session.flash('aviso', `Papel de ${target.name || target.email} alterado.`)
    }
    return response.redirect('/admin/usuarios')
  }

  async disable(ctx: HttpContext) {
    return this.setDisabled(ctx, true)
  }

  async enable(ctx: HttpContext) {
    return this.setDisabled(ctx, false)
  }

  private async setDisabled(ctx: HttpContext, disabled: boolean) {
    const { auth, response, session } = ctx
    const target = await this.findEditable(ctx)

    if (Boolean(target.disabledAt) !== disabled) {
      await db.transaction(async (trx) => {
        target.useTransaction(trx)
        target.disabledAt = disabled ? DateTime.now() : null
        await target.save()
        await audit(
          {
            action: disabled ? 'user_disabled' : 'user_enabled',
            actorId: auth.getUserOrFail().id,
            subjectType: 'user',
            subjectId: target.id,
          },
          trx
        )
      })
      session.flash(
        'aviso',
        disabled
          ? `Acesso de ${target.name || target.email} desativado.`
          : `Acesso de ${target.name || target.email} reativado.`
      )
    }
    return response.redirect('/admin/usuarios')
  }

  /**
   * O alvo de uma ação do painel. Admins (inclusive quem está agindo) só
   * mudam pelo comando no servidor: 403.
   */
  private async findEditable({ auth, params, response }: HttpContext): Promise<User> {
    /* A rota já filtra (`start/routes.ts`); a checagem fica para quem chamar por outra. */
    const id = String(params.id)
    const target = UUID.test(id) ? await User.find(id) : null
    if (!target) {
      response.abort('Pessoa não encontrada.', 404)
    }
    if (target!.role === 'admin' || target!.id === auth.getUserOrFail().id) {
      response.abort('Administradores só mudam pelo comando no servidor.', 403)
    }
    return target!
  }
}
