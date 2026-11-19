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
| passageiro (rede, 429, 5xx, banco) é lançado, para a fila tentar de novo.
|
*/

export const ENGINE = 'groq-whisper-large-v3'

export const NO_SPEECH = 'Não há fala que se possa transcrever neste áudio.'

export type Transcription = 'transcribed' | 'failed' | 'skipped'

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

async function storedTranscript(messageId: string): Promise<GroqTranscript | null> {
  const row = await db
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

export async function transcribe(messageId: string, options: Options = {}): Promise<Transcription> {
  const storage = options.storage ?? audioStorage
  const client = options.groq ?? groq

  const message = await Message.query().where('id', messageId).whereNull('deleted_at').first()
  if (!message || message.status !== 'processando' || !message.convertedKey) return 'skipped'

  let transcript = await storedTranscript(message.id)
  if (!transcript) {
    try {
      const audio = await storage.readConverted(message.convertedKey)
      transcript = await keep(message.id, await client.transcribe(audio, options.signal))
    } catch (error) {
      if (!(error instanceof GroqError) || error.kind === 'retry') throw error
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
      { status: 'pronta', failureReason: null },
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
