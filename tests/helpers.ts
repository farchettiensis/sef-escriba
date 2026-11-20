import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import logger from '@adonisjs/core/services/logger'
import User, { type Role } from '#models/user'
import Meeting from '#models/meeting'
import Message from '#models/message'
import Segment from '#models/segment'
import Version from '#models/version'
import type { MessageStatus } from '#domain/message_status'
import { convertedKey } from '#domain/audio_formats'

export async function makeUser(
  overrides: Partial<{
    email: string
    role: Role
    googleId: string | null
    name: string | null
    disabledAt: DateTime | null
  }> = {}
) {
  return User.create({
    email: 'pessoa@example.com',
    role: 'leitor',
    googleId: null,
    name: null,
    ...overrides,
  })
}

export async function makeAdmin(email = 'admin@example.com') {
  return makeUser({ email, role: 'admin', googleId: `google-${email}` })
}

type MessageOptions = Partial<{
  status: MessageStatus
  heldOn: string
  title: string
  originalFilename: string
  failureReason: string | null
  durationMs: number | null
  converted: boolean
  uploadedBy: string
  deleted: boolean
  attemptsToday: number
  attemptsOn: DateTime | null
  /** Rascunho atual, na tabela `segments`. */
  draft: string[]
  /** Texto da versão aprovada; com ele a mensagem ganha `approved_version_id`. */
  approved: string[]
}>

/** Uma mensagem pronta para as telas, com rascunho e versão aprovada opcionais. */
export async function makeMessage(options: MessageOptions = {}) {
  const id = randomUUID()
  let author = options.uploadedBy
  if (!author) {
    const uploader = await makeUser({
      email: `${id}@example.com`,
      role: 'revisor',
      name: 'Fernanda B.',
    })
    author = uploader.id
  }
  const meeting = await Meeting.firstOrCreate(
    { heldOn: DateTime.fromISO(options.heldOn ?? '2026-11-11') },
    { notes: null }
  )
  const status = options.status ?? 'pronta'
  const message = await Message.create({
    id,
    meetingId: meeting.id,
    title: options.title ?? 'Mensagem',
    status: status === 'aprovada' ? 'em_revisao' : status,
    failureReason: options.failureReason ?? null,
    originalKey: `mensagens/${id}/original.ogg`,
    originalFilename: options.originalFilename ?? 'audio.ogg',
    contentType: 'audio/ogg',
    sizeBytes: 1024,
    uploadedBy: author,
    convertedKey: options.converted === false ? null : convertedKey(id),
    durationMs: options.durationMs === undefined ? 18 * 60 * 1000 : options.durationMs,
    attemptsToday: options.attemptsToday ?? 0,
    attemptsOn: options.attemptsOn ?? null,
    deletedAt: options.deleted ? DateTime.now() : null,
    deletedBy: options.deleted ? author : null,
  })

  const toSegments = (texts: string[]) =>
    texts.map((text, position) => ({
      position,
      startMs: position * 10_000,
      endMs: position * 10_000 + 9_000,
      text,
      confidence: null,
    }))

  if (options.draft) {
    await Segment.createMany(toSegments(options.draft).map((one) => ({ ...one, messageId: id })))
  }
  if (options.approved) {
    const version = await Version.create({
      messageId: id,
      number: 1,
      segments: toSegments(options.approved),
      authorId: author,
    })
    message.approvedVersionId = version.id
    message.status = status
    await message.save()
  }
  return message
}

/**
 * Captura o que o logger escreve enquanto `run` roda (C23). Sobe o nível para
 * `trace`, para nada escapar, e devolve as linhas.
 */
export async function captureLogs(run: () => Promise<unknown>): Promise<string> {
  const symbol = Object.getOwnPropertySymbols(logger.pino).find(
    (one) => one.description === 'pino.stream'
  )!
  const stream = (logger.pino as any)[symbol] as { write: (line: string) => unknown }
  const original = stream.write
  const previousLevel = logger.pino.level
  const lines: string[] = []
  stream.write = (line: string) => {
    lines.push(line)
    return true
  }
  logger.pino.level = 'trace'
  try {
    await run()
    /* Prova de que a captura funciona. */
    logger.info('marcador de captura')
  } finally {
    stream.write = original
    logger.pino.level = previousLevel
  }
  return lines.join('\n')
}
