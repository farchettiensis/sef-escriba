import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import { Exception } from '@adonisjs/core/exceptions'
import db from '@adonisjs/lucid/services/db'
import { knex } from '@adonisjs/queue/drivers/knex_adapter'
import type User from '#models/user'
import Meeting from '#models/meeting'
import { canPerformMessageAction, type MessageAction } from '#domain/permissions'
import { visibleMessages, messageNotFound } from '#services/message_visibility'
import { audit } from '#services/audit'
import DeleteMessageAudio, { deleteMessageAudio } from '#jobs/delete_message_audio'
import { today, ZONE } from '#services/uploads'
import { UPLOAD_EXPIRES_IN } from '#services/audio_storage'
import { convertedKey } from '#domain/audio_formats'

function validTitle(title: unknown): title is string {
  return typeof title === 'string' && title.trim().length > 0 && [...title.trim()].length <= 120
}

function validMeetingDate(date: unknown): date is string {
  return (
    typeof date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    DateTime.fromFormat(date, 'yyyy-MM-dd', { zone: ZONE }).isValid &&
    date >= '2000-01-01' &&
    date <= today()
  )
}

/** Toda escrita relê e trava a mensagem pelo escopo correto, dentro da transação. */
export async function manageMessage(
  user: User,
  id: string,
  action: MessageAction,
  metadata?: { title: unknown; date?: unknown }
) {
  if (!canPerformMessageAction(user, action)) throw new Exception('Sem permissão.', { status: 403 })
  const keys = await db.transaction(async (trx) => {
    const message = await visibleMessages(user, {
      trash: action === 'restaurar' || action === 'excluir_de_vez',
    })
      .useTransaction(trx)
      .where('messages.id', id)
      .forUpdate()
      .first()
    if (!message) throw messageNotFound()
    message.useTransaction(trx)
    let auditAction: string
    if (action === 'renomear') {
      if (!metadata || !validTitle(metadata.title)) {
        throw new Exception('Informe um título de até 120 caracteres.', { status: 422 })
      }
      // O Acervo altera só o título da linha. A ficha também pode transferir a mensagem.
      if ('date' in metadata) {
        if (!validMeetingDate(metadata.date)) {
          throw new Exception('Informe uma data de reunião válida, entre 2000 e hoje.', {
            status: 422,
          })
        }
        await trx.rawQuery(
          `INSERT INTO meetings (id, held_on, created_at, updated_at) VALUES (?, ?, now(), now()) ON CONFLICT (held_on) DO NOTHING`,
          [randomUUID(), metadata.date]
        )
        const meeting = await Meeting.query({ client: trx })
          .where('held_on', metadata.date)
          .forUpdate()
          .firstOrFail()
        if (message.meetingId !== meeting.id) {
          const [last] = await trx
            .from('messages')
            .where('meeting_id', meeting.id)
            .max('position as max')
          message.position = Number(last?.max ?? -1) + 1
          message.meetingId = meeting.id
        }
      }
      message.title = metadata.title.trim()
      auditAction = 'message_renamed'
    } else if (action === 'excluir') {
      message.deletedAt = DateTime.now()
      message.deletedBy = user.id
      auditAction = 'message_deleted'
    } else if (action === 'restaurar') {
      message.deletedAt = null
      message.deletedBy = null
      auditAction = 'message_restored'
    } else if (action === 'excluir_de_vez') {
      // O convertido pode existir sem ainda ter sido associado pelo preparo.
      const audioKeys = [
        ...new Set([message.originalKey, message.convertedKey ?? convertedKey(message.id)]),
      ]
      await trx
        .from('queue_jobs')
        .whereRaw("data::jsonb -> 'payload' ->> 'messageId' = ?", [message.id])
        .delete()
      // Versões saem apenas pela cascata; a transação ainda pode ser revertida.
      await message.delete()
      await audit(
        { action: 'message_purged', actorId: user.id, subjectType: 'message', subjectId: id },
        trx
      )
      // Uma URL de PUT emitida antes da exclusão continua válida até vencer.
      // A limpeza imediata remove o que existe agora; esta retira um PUT tardio.
      await DeleteMessageAudio.dispatch({ keys: audioKeys })
        .in(UPLOAD_EXPIRES_IN)
        .with(knex(trx.knexClient))
        .run()
      return audioKeys
    } else {
      throw new Exception('Ação inválida.', { status: 400 })
    }
    await message.save()
    await audit(
      { action: auditAction, actorId: user.id, subjectType: 'message', subjectId: id },
      trx
    )
    return null
  })
  if (keys) {
    // Só depois do COMMIT. A tarefa durável repete se o S3 ou este processo falhar.
    try {
      await deleteMessageAudio({ keys })
    } catch {
      return false
    }
  }
  return true
}
