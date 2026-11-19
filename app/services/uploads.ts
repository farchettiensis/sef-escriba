import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import drive from '@adonisjs/drive/services/main'
import Meeting from '#models/meeting'
import Message from '#models/message'
import type User from '#models/user'
import {
  AUDIO_FORMATS,
  MAX_AUDIO_BYTES,
  audioExtension,
  extensionOfKey,
  originalKey,
  type AudioExtension,
} from '#domain/audio_formats'
import audioStorage from '#services/audio_storage'
import { audit } from '#services/audit'
import { transition } from '#services/message_transition'
import PrepareAudio from '#jobs/prepare_audio'

/*
|--------------------------------------------------------------------------
| Envio de áudios (C15, C22)
|--------------------------------------------------------------------------
|
| O navegador pede uma URL, manda o arquivo direto ao armazenamento e
| confirma. O servidor escolhe a chave, assina o tipo e o tamanho, e confere o
| objeto antes de a mensagem sair de `enviando`. Quem não confirma em um dia
| é descartado por `uploads:cleanup`.
|
*/

export const ZONE = 'America/Sao_Paulo'

/** Uma mensagem em `enviando` mais velha que isto é descartada. */
export const STALE_AFTER = { days: 1 }

/*
 * Depois disto, a confirmação não vale mais: a URL de envio venceu há muito, e
 * a limpeza (um dia) nunca corre junto com uma confirmação.
 */
export const CONFIRM_WITHIN = { hours: 1 }

const MAX_TITLE = 120

/** Em produção, sem S3, o envio fica desligado: o disco do container some (C15). */
export function uploadsEnabled(options: { disk: 'fs' | 's3'; nodeEnv: string | undefined }) {
  return !(options.disk === 'fs' && options.nodeEnv === 'production')
}

export function today(): string {
  return DateTime.now().setZone(ZONE).toISODate()!
}

export type UploadRefusal = 'formato' | 'tamanho' | 'data'

export type UploadRequest = { filename: string; size: number; heldOn: string }

/**
 * Confere o que o navegador declarou. O tipo vem da extensão, pela tabela do
 * servidor; o que o navegador diz do tipo não entra.
 */
export function checkUpload(
  input: UploadRequest
): { ok: true; extension: AudioExtension } | { ok: false; reason: UploadRefusal } {
  const extension = audioExtension(input.filename)
  if (!extension) return { ok: false, reason: 'formato' }
  if (!Number.isSafeInteger(input.size) || input.size <= 0 || input.size > MAX_AUDIO_BYTES) {
    return { ok: false, reason: 'tamanho' }
  }
  const date = DateTime.fromFormat(input.heldOn, 'yyyy-MM-dd', { zone: ZONE })
  if (!date.isValid || input.heldOn > today() || input.heldOn < '2000-01-01') {
    return { ok: false, reason: 'data' }
  }
  return { ok: true, extension }
}

/** O nome sem a extensão; renomear vem depois, na revisão. */
export function titleFromFilename(filename: string): string {
  const dot = filename.lastIndexOf('.')
  const base = (dot > 0 ? filename.slice(0, dot) : filename).trim()
  return [...(base || 'Mensagem')].slice(0, MAX_TITLE).join('').trim()
}

/**
 * Cria a reunião do dia se preciso e a mensagem em `enviando`, na posição
 * seguinte da reunião. A trava na linha da reunião ordena envios simultâneos.
 */
export async function startUpload(
  user: User,
  input: UploadRequest & { extension: AudioExtension }
): Promise<{ message: Message; url: string }> {
  const message = await db.transaction(async (trx) => {
    await trx.rawQuery(
      `INSERT INTO meetings (id, held_on, created_at, updated_at)
       VALUES (?, ?, now(), now()) ON CONFLICT (held_on) DO NOTHING`,
      [randomUUID(), input.heldOn]
    )
    const meeting = await Meeting.query({ client: trx })
      .where('held_on', input.heldOn)
      .forUpdate()
      .firstOrFail()

    const last = await trx.from('messages').where('meeting_id', meeting.id).max('position as max')
    const max = last[0]?.max
    const id = randomUUID()

    return Message.create(
      {
        id,
        meetingId: meeting.id,
        title: titleFromFilename(input.filename),
        status: 'enviando',
        originalKey: originalKey(id, input.extension),
        originalFilename: input.filename,
        contentType: AUDIO_FORMATS[input.extension],
        sizeBytes: input.size,
        position: max === null || max === undefined ? 0 : Number(max) + 1,
        uploadedBy: user.id,
      },
      { client: trx }
    )
  })

  return { message, url: await audioStorage.uploadUrl(message) }
}

/**
 * Um envio de quem pede: em `enviando` dentro do prazo da confirmação, ou já
 * confirmado. De outra pessoa, ou vencido, não existe.
 */
export function ownUpload(user: User, id: string) {
  return Message.query()
    .where('id', id)
    .where('uploaded_by', user.id)
    .whereNull('deleted_at')
    .where((query) =>
      query
        .whereNot('status', 'enviando')
        .orWhere('created_at', '>', DateTime.now().minus(CONFIRM_WITHIN).toJSDate())
    )
    .first()
}

/**
 * Confere o objeto: existe e tem o tamanho assinado. Então `enviada`, o ETag,
 * a auditoria e o job de preparo, juntos: se a transação não confirma, não há
 * job; se confirma, há. Senão apaga o objeto e a mensagem.
 */
export async function confirmUpload(user: User, message: Message): Promise<boolean> {
  const inspection = await audioStorage.inspect(message.originalKey)
  if (!inspection.exists || inspection.size !== message.sizeBytes) {
    await discard(message)
    return false
  }

  await db.transaction(async (trx) => {
    message.useTransaction(trx)
    await transition(message, 'enviando', 'enviada')
    /* O worker só baixa este objeto: regravado depois daqui, a mensagem falha (C15). */
    message.originalEtag = inspection.etag
    await message.save()
    await audit(
      {
        action: 'message_uploaded',
        actorId: user.id,
        subjectType: 'message',
        subjectId: message.id,
        data: {
          meetingId: message.meetingId,
          sizeBytes: message.sizeBytes,
          extension: extensionOfKey(message.originalKey),
        },
      },
      trx
    )
    await PrepareAudio.enqueue(message.id, trx)
  })
  return true
}

/**
 * Apaga o objeto e depois a linha, só se ainda estiver em `enviando`. Se
 * apagar o objeto falha, a linha fica e a próxima limpeza tenta de novo.
 */
async function discard(message: Message): Promise<void> {
  await drive.use().delete(message.originalKey)
  await Message.query()
    .where('id', message.id)
    .where('status', 'enviando')
    .whereNull('deleted_at')
    .delete()
}

/**
 * `uploads:cleanup`: descarta o que ficou em `enviando` por mais de um dia.
 * Uma falha num envio não para os outros; ele fica para a próxima limpeza.
 */
export async function discardStaleUploads(
  now = DateTime.now()
): Promise<{ discarded: number; failed: number }> {
  const stale = await Message.query()
    .where('status', 'enviando')
    .whereNull('deleted_at')
    .where('created_at', '<', now.minus(STALE_AFTER).toJSDate())
    .orderBy('created_at')
  let failed = 0
  for (const message of stale) {
    try {
      await discard(message)
    } catch {
      failed++
    }
  }
  return { discarded: stale.length - failed, failed }
}
