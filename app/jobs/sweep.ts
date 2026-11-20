import { Job } from '@adonisjs/queue'
import type { JobOptions } from '@adonisjs/queue/types'
import logger from '@adonisjs/core/services/logger'
import PrepareAudio from '#jobs/prepare_audio'
import Transcribe from '#jobs/transcribe'
import { sweep } from '#services/sweep'

/** A varredura de `app/services/sweep.ts`, agendada de hora em hora (`start/scheduler.ts`). */
export default class Sweep extends Job<Record<string, never>> {
  static override options: JobOptions = {
    name: 'sweep',
    /* A próxima hora tenta de novo. */
    maxRetries: 0,
    timeout: '5m',
  }

  async execute() {
    const result = await sweep({
      prepare: (messageId) => PrepareAudio.enqueue(messageId),
      transcribe: (messageId, trx) => Transcribe.enqueue(messageId, trx),
    })
    /* Só contagens (C23). */
    logger.info(result, 'varredura')
  }
}
