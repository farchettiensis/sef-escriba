import { Exception } from '@adonisjs/core/exceptions'
import { today } from '#services/uploads'
import type { HttpContext } from '@adonisjs/core/http'
import { manageMessage } from '#services/message_management'
import { findReadableOrFail, meetingDay, meetingOf, statusView } from '#services/archive'
import { visibleMessages } from '#services/message_visibility'
import { dateTime } from '#services/format'

export default class MessageManagementController {
  async edit({ auth, params, view }: HttpContext) {
    const message = await findReadableOrFail(auth.getUserOrFail(), params.id)
    const meeting = await meetingOf(message)
    return view.render('pages/renomear', {
      message,
      title: message.title,
      date: meetingDay(meeting).toISODate(),
      maxDate: today(),
      error: null,
    })
  }

  async rename({ auth, params, request, response, session, view }: HttpContext) {
    const input = { title: request.input('titulo'), date: request.input('dataReuniao') }
    const titleOnly = request.input('somenteTitulo') === true
    const user = auth.getUserOrFail()
    try {
      await manageMessage(user, params.id, 'renomear', titleOnly ? { title: input.title } : input)
    } catch (error) {
      if (!(error instanceof Exception) || error.status !== 422) throw error
      if (titleOnly) return response.unprocessableEntity({ erro: error.message })
      const message = await findReadableOrFail(user, params.id)
      return response.status(422).send(
        await view.render('pages/renomear', {
          message,
          title: typeof input.title === 'string' ? input.title : message.title,
          date: typeof input.date === 'string' ? input.date : '',
          maxDate: today(),
          error: error.message,
        })
      )
    }
    if (titleOnly) return response.ok({ titulo: input.title.trim() })
    session.flash('aviso', 'Título e data da reunião atualizados.')
    return response.redirect(`/mensagens/${params.id}`)
  }

  async remove({ auth, params, response }: HttpContext) {
    await manageMessage(auth.getUserOrFail(), params.id, 'excluir')
    return response.redirect('/')
  }

  async trash({ auth, view, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const messages = await visibleMessages(user, { trash: true }).orderBy('deleted_at', 'desc')
    const rows = []
    for (const message of messages) {
      const meeting = await meetingOf(message)
      rows.push({
        message,
        day: meetingDay(meeting).toFormat('dd/MM/yyyy'),
        status: statusView(message, user),
      })
    }
    return view.render('pages/admin/lixeira', {
      rows,
      dateTime,
      notice: session.flashMessages.get('aviso') ?? null,
    })
  }

  async restore({ auth, params, response, session }: HttpContext) {
    await manageMessage(auth.getUserOrFail(), params.id, 'restaurar')
    session.flash('aviso', 'Mensagem restaurada ao acervo.')
    return response.redirect('/admin/lixeira')
  }

  async purge({ auth, params, response, session }: HttpContext) {
    const cleaned = await manageMessage(auth.getUserOrFail(), params.id, 'excluir_de_vez')
    session.flash(
      'aviso',
      cleaned
        ? 'Mensagem excluída de vez.'
        : 'Mensagem excluída. A limpeza dos áudios está na fila e será tentada novamente.'
    )
    return response.redirect('/admin/lixeira')
  }
}
