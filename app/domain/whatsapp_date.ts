import { DateTime } from 'luxon'

/** Data civil no nome do WhatsApp; o chamador escolhe o fallback quando não existe. */
export function whatsappDate(filename: string): string | null {
  const match = /^WhatsApp Audio (\d{4}-\d{2}-\d{2}) at \d{2}\.\d{2}\.\d{2}(?:\.[a-z0-9]+)?$/i.exec(
    filename
  )
  if (!match) return null
  const date = DateTime.fromISO(match[1], { zone: 'America/Sao_Paulo' })
  return date.isValid ? date.toISODate() : null
}
