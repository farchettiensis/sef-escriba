import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import Meeting from '#models/meeting'
import type Message from '#models/message'
import Segment from '#models/segment'
import type User from '#models/user'
import Version, { type VersionSegment } from '#models/version'
import { canPerformMessageAction } from '#domain/permissions'
import type { MessageStatus } from '#domain/message_status'
import { findVisibleOrFail, messageNotFound, visibleMessages } from '#services/message_visibility'
import { retryHelps } from '#services/failure_reasons'
import { RETRIES_PER_DAY } from '#services/retry'
import { today } from '#services/uploads'

/*
|--------------------------------------------------------------------------
| Acervo e leitura (C13)
|--------------------------------------------------------------------------
|
| Tudo passa por `visibleMessages`, sem `trash`: ninguém vê excluídas aqui.
| O leitor vê só o que tem versão aprovada, lê só ela e vê toda mensagem
| como aprovada, inclusive a que voltou para revisão: o rascunho não existe
| para ele, nem como estado.
|
*/

export const MEETINGS_PER_PAGE = 10

/** O que a tela e `GET /mensagens/:id/situacao` mostram de uma mensagem. */
export type StatusView = {
  status: MessageStatus
  label: string
  css: string
  /** Enviada ou processando: a página pergunta de novo a cada 5 s. */
  pending: boolean
  canRetry: boolean
}

/** Revisor e admin leem o rascunho e o estado dele; o leitor, só a versão aprovada. */
export function seesDrafts(user: User) {
  return user.role === 'admin' || user.role === 'revisor'
}

/** Revisor e admin abrem a revisão da pronta, da em revisão e da aprovada (#23). */
export function canReview(message: Message, user: User) {
  return (
    canPerformMessageAction(user, 'editar') &&
    (message.status === 'pronta' ||
      message.status === 'em_revisao' ||
      message.status === 'aprovada')
  )
}

/** Tentativas que já foram hoje; outro dia zera (C22). */
export function attemptsToday(message: Message): number {
  return message.attemptsOn?.toISODate() === today() ? message.attemptsToday : 0
}

export function statusView(message: Message, user: User): StatusView {
  if (!seesDrafts(user)) {
    return {
      status: 'aprovada',
      label: 'Aprovada',
      css: 'estado-aprovada',
      pending: false,
      canRetry: false,
    }
  }
  const view = (label: string, css: string) => ({
    status: message.status,
    label,
    css,
    pending: message.status === 'enviada' || message.status === 'processando',
    canRetry:
      message.status === 'falhou' &&
      canPerformMessageAction(user, 'reprocessar') &&
      retryHelps(message.failureReason) &&
      attemptsToday(message) < RETRIES_PER_DAY,
  })
  switch (message.status) {
    case 'enviando':
      return view('Enviando', 'estado-processando')
    case 'enviada':
      return view('Na fila', 'estado-processando')
    case 'processando':
      /* O convertido existe depois do preparo; antes dele, o preparo ainda roda. */
      return view(
        message.convertedKey ? 'Transcrevendo' : 'Preparando o áudio',
        'estado-processando'
      )
    case 'pronta':
      return view('Pronta para revisão', 'estado-pronta')
    case 'em_revisao':
      return view('Em revisão', 'estado-revisao')
    case 'aprovada':
      return view('Aprovada', 'estado-aprovada')
    case 'falhou':
      return view('Falhou', 'estado-falhou')
  }
}

/* Em envio ainda não é mensagem: o envio não foi confirmado. */
function listed(user: User) {
  return visibleMessages(user).whereNot('messages.status', 'enviando')
}

export type ArchivePage = {
  meetings: Array<{ meeting: Meeting; messages: Message[] }>
  total: number
  meetingCount: number
  waiting: number
  page: number
  lastPage: number
  first: number
  last: number
}

/** Reuniões com alguma mensagem visível, mais recentes primeiro, 10 por página. */
export async function archivePage(user: User, page: number): Promise<ArchivePage> {
  const [counts] = await listed(user)
    .select(
      db.raw('count(*) as total'),
      db.raw('count(distinct messages.meeting_id) as meetings'),
      db.raw(`count(*) filter (where messages.status = 'pronta') as waiting`)
    )
    .pojo<{ total: string | number; meetings: string | number; waiting: string | number }>()
  const total = Number(counts?.total ?? 0)
  const meetingCount = Number(counts?.meetings ?? 0)
  const waiting = seesDrafts(user) ? Number(counts?.waiting ?? 0) : 0

  const lastPage = Math.max(1, Math.ceil(meetingCount / MEETINGS_PER_PAGE))
  const current = Math.min(Math.max(1, page), lastPage)
  const meetings = await Meeting.query()
    .whereIn('id', listed(user).select('messages.meeting_id'))
    .orderBy('held_on', 'desc')
    .offset((current - 1) * MEETINGS_PER_PAGE)
    .limit(MEETINGS_PER_PAGE)

  const messages = meetings.length
    ? await listed(user)
        .whereIn(
          'messages.meeting_id',
          meetings.map((one) => one.id)
        )
        .orderBy('messages.position')
        .orderBy('messages.created_at')
    : []

  const first = meetingCount ? (current - 1) * MEETINGS_PER_PAGE + 1 : 0
  return {
    meetings: meetings.map((meeting) => ({
      meeting,
      messages: messages.filter((one) => one.meetingId === meeting.id),
    })),
    total,
    meetingCount,
    waiting,
    page: current,
    lastPage,
    first,
    last: first ? first + meetings.length - 1 : 0,
  }
}

/**
 * A mensagem de uma rota da leitura (C13). Em envio ainda não é mensagem,
 * como no acervo: 404 como o que não se vê.
 */
export async function findReadableOrFail(user: User, id: string): Promise<Message> {
  const message = await findVisibleOrFail(user, id)
  if (message.status === 'enviando') {
    throw messageNotFound()
  }
  return message
}

/** A página pedida em `?pagina=`; o que não for número vira a primeira. */
export function pageNumber(value: unknown): number {
  const page = Number.parseInt(String(value ?? ''), 10)
  return Number.isSafeInteger(page) && page > 0 ? page : 1
}

/** O texto da versão aprovada, na ordem; vazio se ainda não há. */
async function approvedSegments(message: Message): Promise<VersionSegment[]> {
  if (!message.approvedVersionId) return []
  const version = await Version.query()
    .where('id', message.approvedVersionId)
    .where('message_id', message.id)
    .firstOrFail()
  return [...version.segments].sort((a, b) => a.position - b.position)
}

/** O rascunho atual, na tabela `segments`. */
async function draftSegments(message: Message): Promise<VersionSegment[]> {
  const segments = await Segment.query().where('message_id', message.id).orderBy('position')
  return segments.map(({ position, startMs, endMs, text, confidence }) => ({
    position,
    startMs,
    endMs,
    text,
    confidence,
  }))
}

/**
 * O texto que a pessoa lê (C13): o leitor, a versão aprovada; revisor e
 * admin, o rascunho atual.
 */
export async function readingSegments(message: Message, user: User): Promise<VersionSegment[]> {
  const segments = seesDrafts(user) ? await draftSegments(message) : await approvedSegments(message)
  /* Trecho esvaziado na revisão sai da leitura, como já sai das exportações. */
  return segments.filter((segment) => segment.text.length > 0)
}

/**
 * O texto que sai numa exportação (C13, C25): a versão aprovada; o rascunho
 * só quando pedido, só para quem pode exportá-lo e só se tiver texto. `null`
 * quando não há o que exportar para esta pessoa: a rota responde 404, como o
 * que não se vê.
 */
export async function exportSegments(
  message: Message,
  user: User,
  draft: boolean
): Promise<VersionSegment[] | null> {
  if (draft) {
    if (!canPerformMessageAction(user, 'exportar_rascunho')) return null
    /* Rascunho sem texto (na fila, processando, falhou) não tem o que exportar. */
    const segments = await draftSegments(message)
    return segments.length ? segments : null
  }
  return message.approvedVersionId ? approvedSegments(message) : null
}

/**
 * O que a ficha oferece para exportar, pela mesma regra de `exportSegments`:
 * `draft` é `'sempre'` quando só há o rascunho, `'opcional'` quando há
 * aprovada e um rascunho diferente dela, `null` quando só há a aprovada.
 * `segments` é o que a página leu (`readingSegments`).
 */
export function exportOptions(
  message: Message,
  user: User,
  status: StatusView,
  segments: readonly VersionSegment[]
): { canExport: boolean; draft: 'sempre' | 'opcional' | null } {
  const hasApproved = !!message.approvedVersionId
  const hasDraft =
    canPerformMessageAction(user, 'exportar_rascunho') &&
    seesDrafts(user) &&
    !status.pending &&
    message.status !== 'falhou' &&
    segments.length > 0
  if (!hasApproved) return { canExport: hasDraft, draft: hasDraft ? 'sempre' : null }
  return { canExport: true, draft: hasDraft && message.status !== 'aprovada' ? 'opcional' : null }
}

export async function meetingOf(message: Message): Promise<Meeting> {
  return Meeting.findOrFail(message.meetingId)
}

/** A data da reunião é só data: lida sem fuso, para não andar um dia. */
export function meetingDay(meeting: Meeting): DateTime {
  return DateTime.fromISO(meeting.heldOn.toISODate()!)
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`
}

/** "3 mensagens de 1 reunião. 1 espera revisão." O leitor conta só as aprovadas. */
export function archiveSummary(archive: ArchivePage, user: User): string {
  const meetings = plural(archive.meetingCount, 'reunião', 'reuniões')
  if (!seesDrafts(user)) {
    return `${plural(archive.total, 'mensagem aprovada', 'mensagens aprovadas')} de ${meetings}.`
  }
  const summary = `${plural(archive.total, 'mensagem', 'mensagens')} de ${meetings}.`
  if (!archive.waiting) return summary
  return `${summary} ${plural(archive.waiting, 'espera', 'esperam')} revisão.`
}
