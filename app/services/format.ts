import type { DateTime } from 'luxon'

const ZONE = 'America/Sao_Paulo'

/** 22/11 */
export function dayMonth(date: DateTime) {
  return date.setZone(ZONE).toFormat('dd/MM')
}

/** 22/11/2026 */
export function fullDate(date: DateTime) {
  return date.setZone(ZONE).toFormat('dd/MM/yyyy')
}
