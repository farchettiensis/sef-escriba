import { Job, exponentialBackoff } from '@adonisjs/queue'
import type { JobOptions } from '@adonisjs/queue/types'
import drive from '@adonisjs/drive/services/main'

export type DeleteAudioPayload = { keys: string[] }

/** Limpeza repetível, enfileirada na transação que removeu a mensagem (C24). */
export async function deleteMessageAudio({ keys }: DeleteAudioPayload) {
  for (const key of keys) await drive.use().delete(key)
}

export default class DeleteMessageAudio extends Job<DeleteAudioPayload> {
  static override options: JobOptions = {
    name: 'delete_message_audio',
    maxRetries: 10,
    retry: { backoff: exponentialBackoff({ baseDelay: '1m', maxDelay: '1h', multiplier: 2 }) },
  }

  async execute() {
    await deleteMessageAudio(this.payload)
  }
}
