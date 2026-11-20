import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import { Exception } from '@adonisjs/core/exceptions'
import type { HttpContext } from '@adonisjs/core/http'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Message from '#models/message'
import Segment from '#models/segment'
import User from '#models/user'
import Version, { type VersionSegment } from '#models/version'
import { audit } from '#services/audit'
import { transition } from '#services/message_transition'
import { engineSegments } from '#services/transcription'
import { hourMinute } from '#services/format'

/*
|--------------------------------------------------------------------------
| Rascunho, versões e aprovação (#23; C10, C19)
|--------------------------------------------------------------------------
|
| O rascunho são os `segments` da mensagem; `draft_revision` conta as
| gravações. Toda escrita no rascunho trava a linha da mensagem
| (`FOR UPDATE`), confere que ela está em revisão, que quem pede é quem
| revisa (`editing_by`) e que a revisão que o editor leu é a atual. Qualquer
| diferença é recusa, sem gravar nada por cima. A escrita, o novo número de
| revisão e a auditoria entram na mesma transação.
|
| Quem chama já conferiu o papel (C14) e a visibilidade da mensagem (C13).
|
*/

export type RefusalReason =
  'conflito' | 'assumida' | 'estado' | 'sem_versao' | 'sem_transcricao' | 'diferente'

/** Recusa com o corpo JSON que o editor mostra. Responde sozinha (Adonis chama `handle`). */
export class DraftRefused extends Exception {
  constructor(
    status: 409 | 422,
    readonly body: { motivo: RefusalReason; erro: string; detalhe?: string; por?: string }
  ) {
    super(body.erro, { status, code: 'E_DRAFT_REFUSED' })
  }

  async handle(error: this, { response }: HttpContext) {
    response.status(error.status).send(error.body)
  }
}

export type TextChange = { posicao: number; texto: string }

/** Nome para a tela; sem a pessoa, "Outra pessoa". */
export function nameOf(user: User | null | undefined) {
  return user ? user.name || user.email : 'Outra pessoa'
}

/** Só posição, tempo e texto contam; a confiança é do motor e não se edita. */
function sameText(draft: VersionSegment[], version: VersionSegment[]) {
  const key = (segments: VersionSegment[]) =>
    JSON.stringify(
      [...segments]
        .sort((a, b) => a.position - b.position)
        .map(({ position, startMs, endMs, text }) => [position, startMs, endMs, text])
    )
  return key(draft) === key(version)
}

async function draftOf(messageId: string, trx?: TransactionClientContract) {
  const segments = await Segment.query({ client: trx })
    .where('message_id', messageId)
    .orderBy('position')
  return segments.map(({ position, startMs, endMs, text, confidence }) => ({
    position,
    startMs,
    endMs,
    text,
    confidence,
  }))
}

export async function latestVersion(messageId: string, trx?: TransactionClientContract) {
  return Version.query({ client: trx })
    .where('message_id', messageId)
    .orderBy('number', 'desc')
    .first()
}

/** A linha da mensagem, travada até o fim da transação. Excluída não existe. */
async function lockMessage(trx: TransactionClientContract, messageId: string) {
  const message = await Message.query({ client: trx })
    .where('id', messageId)
    .whereNull('deleted_at')
    .forUpdate()
    .first()
  if (!message) {
    throw new Exception('Mensagem não encontrada', { status: 404, code: 'E_MESSAGE_NOT_FOUND' })
  }
  return message
}

/**
 * Trava a mensagem para escrever no rascunho: em revisão, com `user` revisando
 * e, com `revision`, sem ninguém ter gravado depois que o editor leu.
 */
async function lockForEditing(
  trx: TransactionClientContract,
  user: User,
  messageId: string,
  revision?: number
) {
  const message = await lockMessage(trx, messageId)
  if (message.status !== 'em_revisao') {
    throw new DraftRefused(409, {
      motivo: 'estado',
      erro: 'Esta mensagem não está mais em revisão.',
      detalhe: 'Recarregue a página.',
    })
  }
  if (message.editingBy !== user.id) {
    const holder = message.editingBy ? await User.find(message.editingBy, { client: trx }) : null
    const by = nameOf(holder)
    const at = message.editingSince ? ` às ${hourMinute(message.editingSince)}` : ''
    throw new DraftRefused(409, {
      motivo: 'assumida',
      erro: holder
        ? `${by} assumiu a revisão${at}.`
        : 'Você não está mais revisando esta mensagem.',
      detalhe:
        'O que você salvou antes continua no rascunho. Para voltar a editar, assuma a revisão de novo.',
      por: by,
    })
  }
  if (revision !== undefined && message.draftRevision !== revision) {
    throw new DraftRefused(409, {
      motivo: 'conflito',
      erro: 'Suas últimas alterações não foram salvas.',
      /* `updated_at` muda também ao abrir e assumir: não serve de hora da gravação. */
      detalhe:
        'Outra gravação chegou depois que você abriu o rascunho, em outra aba ou por outra pessoa, e o Escriba não grava por cima.',
    })
  }
  return message
}

async function bumpRevision(message: Message) {
  message.draftRevision += 1
  await message.save()
  return message.draftRevision
}

export type ReviewOpening = {
  message: Message
  /** Quem revisa agora; nulo na aprovada. */
  holder: User | null
}

/**
 * Abrir a revisão. A pronta vai para `em_revisao` com quem abriu; a em
 * revisão sem ninguém fica com quem abriu. Se outra pessoa revisa, nada muda:
 * a tela mostra quem é, e assumir é outro pedido.
 */
export async function openReview(user: User, messageId: string): Promise<ReviewOpening> {
  return db.transaction(async (trx) => {
    const message = await lockMessage(trx, messageId)
    const from = message.status
    const free = message.status === 'pronta' || (from === 'em_revisao' && !message.editingBy)
    if (free) {
      if (from === 'pronta') await transition(message, 'pronta', 'em_revisao')
      message.editingBy = user.id
      message.editingSince = DateTime.now()
      await message.save()
      await audit(
        {
          action: 'message_review_started',
          actorId: user.id,
          subjectType: 'message',
          subjectId: message.id,
          data: { from },
        },
        trx
      )
    }
    const holder =
      message.status !== 'em_revisao' || !message.editingBy
        ? null
        : message.editingBy === user.id
          ? user
          : await User.find(message.editingBy, { client: trx })
    return { message, holder }
  })
}

/** "Assumir a revisão": quem revisava perde o direito de gravar. */
export async function takeReview(user: User, messageId: string) {
  return db.transaction(async (trx) => {
    const message = await lockMessage(trx, messageId)
    if (message.status !== 'em_revisao') {
      throw new DraftRefused(409, {
        motivo: 'estado',
        erro: 'Esta mensagem não está em revisão.',
        detalhe: 'Recarregue a página.',
      })
    }
    if (message.editingBy === user.id) return
    const from = message.editingBy
    message.editingBy = user.id
    message.editingSince = DateTime.now()
    await message.save()
    await audit(
      {
        action: 'message_review_taken',
        actorId: user.id,
        subjectType: 'message',
        subjectId: message.id,
        data: { from },
      },
      trx
    )
  })
}

/** Salvar: grava só os trechos que mudaram, se a revisão confere. Devolve a nova revisão. */
export async function saveDraft(
  user: User,
  messageId: string,
  revision: number,
  changes: TextChange[]
) {
  return db.transaction(async (trx) => {
    const message = await lockForEditing(trx, user, messageId, revision)
    const positions = [...new Set(changes.map((one) => one.posicao))]
    const existing = await Segment.query({ client: trx })
      .where('message_id', message.id)
      .whereIn('position', positions)
      .select('position')
    if (existing.length !== positions.length) {
      throw new DraftRefused(422, {
        motivo: 'estado',
        erro: 'Um dos trechos não existe nesta mensagem.',
        detalhe: 'Recarregue a página.',
      })
    }
    /* Um UPDATE só, com a linha da mensagem travada pelo menor tempo. O último texto de uma posição vale. */
    const latest = new Map(changes.map((one) => [one.posicao, one.texto.trim()]))
    const values = [...latest].flatMap(([position, text]) => [position, text])
    await trx.rawQuery(
      `UPDATE segments AS s SET text = v.text
       FROM (VALUES ${[...latest].map(() => '(?::integer, ?::text)').join(', ')}) AS v(position, text)
       WHERE s.message_id = ? AND s.position = v.position`,
      [...values, message.id]
    )
    const next = await bumpRevision(message)
    await audit(
      {
        action: 'message_draft_saved',
        actorId: user.id,
        subjectType: 'message',
        subjectId: message.id,
        data: { revision: next, positions: positions.sort((a, b) => a - b) },
      },
      trx
    )
    return { revision: next, savedAt: message.updatedAt }
  })
}

/**
 * Para onde descartar leva o rascunho: `versao` é a última versão (sem versão,
 * o motor, como antes); `transcricao` é sempre o resultado bruto do motor, e as
 * versões e a aprovada ficam como estão (#50).
 */
export type DiscardTarget = 'versao' | 'transcricao'

/** Descartar: o rascunho volta à última versão ou à transcrição automática. */
export async function discardDraft(
  user: User,
  messageId: string,
  revision: number,
  destination: DiscardTarget = 'versao'
) {
  return db.transaction(async (trx) => {
    const message = await lockForEditing(trx, user, messageId, revision)
    const version = destination === 'versao' ? await latestVersion(message.id, trx) : null
    const target = version ? version.segments : await engineSegments(message.id, trx)
    if (!target) {
      throw new DraftRefused(
        422,
        destination === 'transcricao'
          ? { motivo: 'sem_transcricao', erro: 'Não há transcrição automática para onde voltar.' }
          : {
              motivo: 'sem_versao',
              erro: 'Não há versão nem transcrição automática para onde voltar.',
            }
      )
    }
    await Segment.query({ client: trx }).where('message_id', message.id).delete()
    await Segment.createMany(
      target.map(({ position, startMs, endMs, text, confidence }) => ({
        messageId: message.id,
        position,
        startMs,
        endMs,
        text,
        confidence,
      })),
      { client: trx }
    )
    const next = await bumpRevision(message)
    await audit(
      {
        action: 'message_draft_discarded',
        actorId: user.id,
        subjectType: 'message',
        subjectId: message.id,
        /* O destino que valeu: sem versão, `versao` também cai no motor. */
        data: {
          revision: next,
          destino: version ? 'versao' : 'transcricao',
          toVersion: version?.number ?? null,
        },
      },
      trx
    )
    return { revision: next }
  })
}

/** Concluir a edição: o rascunho vira a versão seguinte, imutável (C19). */
export async function concludeDraft(user: User, messageId: string, revision: number) {
  return db.transaction(async (trx) => {
    const message = await lockForEditing(trx, user, messageId, revision)
    const draft = await draftOf(message.id, trx)
    const previous = await latestVersion(message.id, trx)
    if (previous && sameText(draft, previous.segments)) {
      throw new DraftRefused(422, {
        motivo: 'diferente',
        erro: `Nada mudou desde a versão ${previous.number}.`,
      })
    }
    const version = await Version.create(
      {
        messageId: message.id,
        number: (previous?.number ?? 0) + 1,
        segments: draft,
        authorId: user.id,
      },
      { client: trx }
    )
    const next = await bumpRevision(message)
    await audit(
      {
        action: 'message_version_created',
        actorId: user.id,
        subjectType: 'message',
        subjectId: message.id,
        data: { versionId: version.id, number: version.number },
      },
      trx
    )
    return { version, revision: next }
  })
}

/**
 * Aprovar: só a última versão, e só com o rascunho igual a ela. Grava o
 * vínculo, muda o estado e audita na mesma transação; ninguém fica revisando.
 */
export async function approve(user: User, messageId: string, revision: number, number: number) {
  return db.transaction(async (trx) => {
    const message = await lockForEditing(trx, user, messageId, revision)
    const version = await latestVersion(message.id, trx)
    if (!version) {
      throw new DraftRefused(422, {
        motivo: 'sem_versao',
        erro: 'Conclua a edição antes de aprovar.',
        detalhe: 'Só uma versão concluída pode ser aprovada.',
      })
    }
    if (version.number !== number) {
      throw new DraftRefused(409, {
        motivo: 'conflito',
        erro: `A última versão agora é a ${version.number}.`,
        detalhe: 'Recarregue a página.',
      })
    }
    if (!sameText(await draftOf(message.id, trx), version.segments)) {
      throw new DraftRefused(422, {
        motivo: 'diferente',
        erro: `O texto mudou desde a versão ${version.number}.`,
        detalhe: 'Conclua a edição de novo antes de aprovar.',
      })
    }
    message.approvedVersionId = version.id
    message.editingBy = null
    message.editingSince = null
    await message.save()
    await transition(message, 'em_revisao', 'aprovada')
    await audit(
      {
        action: 'message_approved',
        actorId: user.id,
        subjectType: 'message',
        subjectId: message.id,
        data: { versionId: version.id, number: version.number },
      },
      trx
    )
    return { version }
  })
}

/** Voltar para revisão: a aprovada continua valendo para o leitor e no histórico. */
export async function reopen(user: User, messageId: string) {
  return db.transaction(async (trx) => {
    const message = await lockMessage(trx, messageId)
    if (message.status !== 'aprovada') {
      throw new DraftRefused(409, {
        motivo: 'estado',
        erro: 'Esta mensagem não está aprovada.',
        detalhe: 'Recarregue a página.',
      })
    }
    await transition(message, 'aprovada', 'em_revisao')
    message.editingBy = user.id
    message.editingSince = DateTime.now()
    await message.save()
    await audit(
      {
        action: 'message_reopened',
        actorId: user.id,
        subjectType: 'message',
        subjectId: message.id,
        data: { approvedVersionId: message.approvedVersionId },
      },
      trx
    )
  })
}

/** O que a tela de revisão precisa saber das versões. */
export async function reviewSummary(message: Message) {
  const latest = await latestVersion(message.id)
  const draft = await draftOf(message.id)
  const counted = await Version.query().where('message_id', message.id).count('* as total').first()
  /* Voltar à transcrição (#50) só aparece se ela existe e não é a própria última versão. */
  const engine = latest ? await engineSegments(message.id) : null
  return {
    draft,
    latest,
    versionCount: Number(counted?.$extras.total ?? 0),
    /* Igual à última versão: pode aprovar, não há o que concluir nem descartar. */
    concluded: latest ? sameText(draft, latest.segments) : false,
    restartable: latest && engine ? !sameText(engine, latest.segments) : false,
  }
}

/** A lista das versões, sem os instantâneos: só número, autor e data. */
export async function versionsOf(messageId: string) {
  return Version.query()
    .where('message_id', messageId)
    .select('id', 'message_id', 'number', 'author_id', 'created_at')
    .orderBy('number', 'desc')
}

export async function versionByNumber(messageId: string, number: number) {
  return Version.query().where('message_id', messageId).where('number', number).first()
}
