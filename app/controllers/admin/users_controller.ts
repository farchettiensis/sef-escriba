import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { errors as vineErrors } from '@vinejs/vine'
import User from '#models/user'
import { UUID } from '#domain/ids'
import { userRoleValidator } from '#validators/user_role'
import { audit } from '#services/audit'
import { dayMonth, fullDate } from '#services/format'
import { removeUserData, UserNotDisabled } from '#services/user_data_removal'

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
    const removals = await db
      .from('audit_events')
      .where('action', 'user.data_removed')
      .select('subject_id', 'created_at')
    const removedAt = new Map(removals.map((row) => [row.subject_id, row.created_at as Date]))

    const rows = users.map((user) => {
      const at = seen.get(user.id)
      const removed = removedAt.get(user.id)
      return {
        user,
        isMe: user.id === me.id,
        isAdmin: user.role === 'admin',
        isRemoved: user.isRemoved,
        disabledOn: user.disabledAt ? dayMonth(user.disabledAt) : null,
        removedOn: removed ? dayMonth(DateTime.fromJSDate(removed)) : null,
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
        const row = await this.lockNotRemoved(ctx, target.id, trx)
        row.role = role
        await row.save()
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
        const row = await this.lockNotRemoved(ctx, target.id, trx)
        row.disabledAt = disabled ? DateTime.now() : null
        await row.save()
        if (disabled) {
          // UPDATE trava as mensagens e só libera quem ainda aponta para esta pessoa.
          const released = await trx
            .from('messages')
            .where('status', 'em_revisao')
            .where('editing_by', row.id)
            .update({ editing_by: null, editing_since: null })
            .returning('id')
          for (const message of released) {
            await audit(
              {
                action: 'message_review_released',
                actorId: auth.getUserOrFail().id,
                subjectType: 'message',
                subjectId: message.id,
                data: { from: row.id },
              },
              trx
            )
          }
        }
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

  async removeData(ctx: HttpContext) {
    const { auth, response, session } = ctx
    const target = await this.findEditable(ctx, { allowRemoved: true })
    if (target.isRemoved) return response.redirect('/admin/usuarios')

    const name = target.name || target.email
    try {
      await removeUserData(target.id, auth.getUserOrFail())
    } catch (error) {
      if (error instanceof UserNotDisabled) {
        return response.status(409).send('Desative o acesso antes de remover os dados.')
      }
      throw error
    }
    session.flash(
      'aviso',
      `Os dados de ${name} foram removidos. No acervo e no histórico, a autoria aparece agora como “pessoa removida”.`
    )
    return response.redirect('/admin/usuarios')
  }

  /**
   * Relê o alvo travado dentro da transação: uma remoção de dados que tenha
   * entrado depois de `findEditable` não deixa a linha ser reativada nem mudar
   * de papel (409).
   */
  private async lockNotRemoved(
    { response }: HttpContext,
    id: string,
    trx: TransactionClientContract
  ): Promise<User> {
    const query = User.query({ client: trx }).where('id', id)
    // Serializa mudanças na pessoa sem bloquear a FK do ator na auditoria
    // de um salvamento que já trava a mensagem (ordem inversa à desativação).
    query.knexQuery.forNoKeyUpdate()
    const row = await query.firstOrFail()
    if (row.isRemoved) response.abort('Os dados desta pessoa foram removidos.', 409)
    return row
  }

  /**
   * O alvo de uma ação do painel. Admins (inclusive quem está agindo) só
   * mudam pelo comando no servidor: 403. De quem teve os dados removidos sobra
   * só o id: não se reativa nem muda de papel (409).
   */
  private async findEditable(
    { auth, params, response }: HttpContext,
    { allowRemoved = false } = {}
  ): Promise<User> {
    /* A rota já filtra (`start/routes.ts`); a checagem fica para quem chamar por outra. */
    const id = String(params.id)
    const target = UUID.test(id) ? await User.find(id) : null
    if (!target) {
      response.abort('Pessoa não encontrada.', 404)
    }
    if (target!.role === 'admin' || target!.id === auth.getUserOrFail().id) {
      response.abort('Administradores só mudam pelo comando no servidor.', 403)
    }
    if (target!.isRemoved && !allowRemoved) {
      response.abort('Os dados desta pessoa foram removidos.', 409)
    }
    return target!
  }
}
