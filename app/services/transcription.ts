import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import env from '#start/env'
import Message from '#models/message'
import Segment from '#models/segment'
import audioStorage, { type AudioStorage } from '#services/audio_storage'
import {
  GROQ_REASONS,
  GroqClient,
  GroqError,
  parseTranscript,
  type GroqTranscript,
} from '#services/groq_client'
import { failMessage, updateIfStatus } from '#services/message_transition'

/*
|--------------------------------------------------------------------------
| Transcrição (B7, C18, C21)
|--------------------------------------------------------------------------
|
| Lê o convertido, chama a Groq e grava a resposta conferida em
| `engine_transcripts`, imutável, antes de qualquer outra coisa. Repetir a
| etapa reaproveita essa resposta em vez de pagar a Groq de novo.
|
| Os segmentos entram numa transação que começa por `processando → pronta`.
| Se ninguém está mais em `processando` (a varredura deu tempo esgotado, a
| mensagem foi para a lixeira), zero linhas: a resposta fica guardada e nenhum
| texto é escrito.
|
| Falha da Groq que não muda se repetida agora (4xx, resposta fora do
| esquema) leva a `falhou` com o motivo, e o job termina sem lançar. Erro
| passageiro (rede, 5xx, banco) é lançado, para a fila tentar de novo.
|
| A cota do dia (#41) não vira falha: a mensagem fica em `processando`,
| aguardando até `quota_wait_until`, e o job termina sem lançar, sem gastar as
| tentativas. A varredura a põe de volta na fila quando o horário passa
| (`app/services/sweep.ts`), e antes disso a Groq não é chamada. O 429 da
| hora com `retry-after` também é espera.
|
*/

export const ENGINE = 'groq-whisper-large-v3'

export const NO_SPEECH = 'Não há fala que se possa transcrever neste áudio.'

/** Até quando uma mensagem espera a cota do dia, contando da primeira espera (#41). */
export const QUOTA_WAIT_LIMIT = { days: 3 }

export type Transcription = 'transcribed' | 'failed' | 'skipped' | 'waiting'

type Options = {
  signal?: AbortSignal
  storage?: AudioStorage
  groq?: GroqClient
}

/* A chave só é lida na hora da chamada, e só o worker a tem (C29). */
export const groq = new GroqClient({ apiKey: () => env.get('GROQ_API_KEY')?.release() })

/**
 * Confiança do segmento entre 0 e 1: a probabilidade média por token que o
 * Whisper deu (`avg_logprob` é o log dela).
 */
export function confidence(avgLogprob: number): number {
  return Math.min(1, Math.max(0, Math.exp(avgLogprob)))
}

export function toSegments(transcript: GroqTranscript) {
  return transcript.segments
    .map((segment) => ({
      startMs: Math.round(segment.start * 1000),
      endMs: Math.round(segment.end * 1000),
      text: segment.text.trim(),
      confidence: confidence(segment.avg_logprob),
    }))
    .filter((segment) => segment.text !== '')
    .map((segment, position) => ({ ...segment, position }))
}

/** Os segmentos do resultado bruto do motor; o "descartar" sem versão volta a eles. */
export async function engineSegments(messageId: string, trx?: TransactionClientContract) {
  const transcript = await storedTranscript(messageId, trx)
  return transcript ? toSegments(transcript) : null
}

async function storedTranscript(
  messageId: string,
  trx?: TransactionClientContract
): Promise<GroqTranscript | null> {
  const row = await (trx ?? db)
    .from('engine_transcripts')
    .where({ message_id: messageId, engine: ENGINE })
    .first()
  /* Foi conferida antes de entrar; conferir de novo é barato. */
  return row ? parseTranscript(row.payload) : null
}

/** Grava uma vez. Se outra execução gravou antes, vale a dela. */
async function keep(messageId: string, transcript: GroqTranscript): Promise<GroqTranscript> {
  await db
    .table('engine_transcripts')
    .insert({
      message_id: messageId,
      engine: ENGINE,
      payload: JSON.stringify(transcript),
      created_at: new Date(),
    })
    .onConflict(['message_id', 'engine'])
    .ignore()
  return (await storedTranscript(messageId))!
}

/*
 * O 429 da hora também é espera, com ou sem uma espera anterior. O limite da
 * hora muda com o plano da Groq (hoje, 30 minutos de áudio por hora), e um lote
 * do acervo antigo leva várias horas: com as 5 tentativas da fila (pouco mais
 * de 1 hora), ia para `falhou` sem nada de errado com o áudio. Esperando, volta
 * na varredura seguinte ao horário pedido, sem gastar as tentativas.
 * Sem `retry-after`, não há horário: fica com a fila.
 */
function hourlyLimit(error: GroqError): boolean {
  return error.kind === 'retry' && error.status === 429 && error.waitS !== undefined
}

/**
 * Marca a espera pela cota do dia, só se a mensagem ainda estiver em
 * `processando` e fora da lixeira. A espera não passa de 3 dias contados do
 * início da primeira: é quando a varredura desiste (`app/services/sweep.ts`).
 */
async function waitForQuota(message: Message, waitS: number): Promise<Transcription> {
  const now = DateTime.now()
  const since = message.quotaWaitSince ?? now
  const until = DateTime.min(now.plus({ seconds: waitS }), since.plus(QUOTA_WAIT_LIMIT))
  const marked = await updateIfStatus(message.id, 'processando', {
    quotaWaitUntil: until,
    quotaWaitSince: since,
  })
  if (!marked) return 'skipped'
  logger.info({ messageId: message.id, waitS }, 'transcrição aguardando a cota do dia')
  return 'waiting'
}

export async function transcribe(messageId: string, options: Options = {}): Promise<Transcription> {
  const storage = options.storage ?? audioStorage
  const client = options.groq ?? groq

  const message = await Message.query().where('id', messageId).whereNull('deleted_at').first()
  if (!message || message.status !== 'processando' || !message.convertedKey) return 'skipped'

  let transcript = await storedTranscript(message.id)
  if (!transcript) {
    /* Um job que sobrou não chama a Groq antes de a cota voltar. */
    if (message.quotaWaitUntil && message.quotaWaitUntil > DateTime.now()) return 'skipped'
    try {
      const audio = await storage.readConverted(message.convertedKey)
      const durationS = message.durationMs === null ? undefined : message.durationMs / 1000
      transcript = await keep(
        message.id,
        await client.transcribe(audio, { signal: options.signal, durationS })
      )
    } catch (error) {
      if (!(error instanceof GroqError)) throw error
      if (error.kind === 'quota' || hourlyLimit(error)) {
        return waitForQuota(message, error.waitS!)
      }
      if (error.kind === 'retry') throw error
      logger.info({ messageId: message.id, kind: error.kind }, 'transcrição recusada')
      await failMessage(message.id, 'processando', GROQ_REASONS[error.kind])
      return 'failed'
    }
  }

  const segments = toSegments(transcript)
  if (segments.length === 0) {
    await failMessage(message.id, 'processando', NO_SPEECH)
    return 'failed'
  }

  return db.transaction(async (trx) => {
    const moved = await updateIfStatus(
      message.id,
      'processando',
      { status: 'pronta', failureReason: null, quotaWaitUntil: null, quotaWaitSince: null },
      trx
    )
    /* Chegou tarde: alguém já tirou a mensagem de `processando`. */
    if (!moved) return 'skipped'
    await Segment.createMany(
      segments.map((segment) => ({ ...segment, messageId: message.id })),
      { client: trx }
    )
    return 'transcribed'
  })
}
