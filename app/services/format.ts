import { DateTime } from 'luxon'

const ZONE = 'America/Sao_Paulo'

/** 22/11 */
export function dayMonth(date: DateTime) {
  return date.setZone(ZONE).toFormat('dd/MM')
}

/** 22/11/2026 */
export function fullDate(date: DateTime) {
  return date.setZone(ZONE).toFormat('dd/MM/yyyy')
}

const WEEKDAYS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo']

/** Quarta, 11 de novembro de 2026. Para datas sem hora (a da reunião). */
export function longDate(date: DateTime) {
  const day = date.setLocale('pt-BR')
  return `${WEEKDAYS[day.weekday - 1]}, ${day.toFormat("d 'de' LLLL 'de' yyyy")}`
}

/** 04/11/2026, 22:31 */
export function dateTime(date: DateTime) {
  return date.setZone(ZONE).toFormat('dd/MM/yyyy, HH:mm')
}

/** 18 min; 1 h 47 min; menos de um minuto vira 1 min. */
export function minutes(ms: number | null) {
  if (ms === null || ms === undefined) return ''
  const total = Math.max(1, Math.round(ms / 60_000))
  if (total < 60) return `${total} min`
  const rest = total % 60
  return rest ? `${Math.floor(total / 60)} h ${rest} min` : `${Math.floor(total / 60)} h`
}

/** 0:41; 10:29; 1:02:05. */
export function clock(ms: number | null) {
  const seconds = Math.max(0, Math.floor((ms ?? 0) / 1000))
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = String(seconds % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/** "20:14" se foi hoje; "17/11/2026, 20:14" se foi antes. Para "revisando desde". */
export function since(date: DateTime) {
  const local = date.setZone(ZONE)
  return local.hasSame(DateTime.now().setZone(ZONE), 'day') ? hourMinute(date) : dateTime(date)
}

/** 20:14, no fuso da SEF. */
export function hourMinute(date: DateTime) {
  return date.setZone(ZONE).toFormat('HH:mm')
}
