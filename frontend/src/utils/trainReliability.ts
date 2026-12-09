import type { Reliability, ReliabilityQuery } from '../types/history'
import type { Clock } from '../types/live'
import type { Metadata } from '../types/system'

const DAY_MS = 86_400_000
const MAX_DAYS = 4
const recordedRange = { first: '2026-11-02', last: '2026-11-06' }
const madridDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit',
})
const dateFormat = new Intl.DateTimeFormat('ca-ES', { dateStyle: 'medium', timeZone: 'UTC' })
const percentFormat = new Intl.NumberFormat('ca-ES', { style: 'percent', maximumFractionDigits: 2 })

function madridDate(timestamp?: string) {
  const time = timestamp ? Date.parse(timestamp) : NaN
  if (!Number.isFinite(time)) return null
  const { year, month, day } = Object.fromEntries(madridDateFormat.formatToParts(time).map(({ type, value }) => [type, value]))
  return `${year}-${month}-${day}`
}

// These are calendar labels. UTC arithmetic keeps them independent of the browser and DST.
function shiftDate(date: string, days: number) {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10)
}

export function reliabilityPeriod(
  clock: Clock | null,
  dataWindow: Metadata['data_window'] | undefined,
  preferredDays: number,
) {
  const today = madridDate(clock?.simulated_at)
  if (!today) return null

  const first = madridDate(clock?.range?.first) ?? dataWindow?.days[0] ?? recordedRange.first
  const last = madridDate(clock?.range?.last) ?? dataWindow?.days.at(-1) ?? recordedRange.last
  const refDate = shiftDate(today, -1)
  if (refDate > last) return null

  const availableDays = Math.max(0, Math.min(MAX_DAYS, (Date.parse(today) - Date.parse(first)) / DAY_MS))
  const days = Math.min(preferredDays, availableDays)
  return { availableDays, days, refDate }
}

export function reliabilityStartDate(refDate: string, days: number) {
  return shiftDate(refDate, 1 - days)
}

export function reliabilityTrainNumber(operator?: string | null, trainNumber?: string | null) {
  return operator === 'renfe' && trainNumber?.trim() ? trainNumber : null
}

export function reliabilityQueryKey({ trainNumber, days, refDate }: ReliabilityQuery) {
  return JSON.stringify([trainNumber, days, refDate])
}

export function matchesReliabilityResponse(query: ReliabilityQuery, response: Reliability) {
  return response?.train_number === query.trainNumber
    && response.dies_analitzats === query.days && response.ref_date === query.refDate
}

export function reliabilityPercentages(data: Reliability) {
  const { viatges, percentatge_retard, percentatge_puntualitat } = data
  return viatges > 0 && percentatge_retard != null && percentatge_puntualitat != null
    ? { delayed: percentatge_retard, punctual: percentatge_puntualitat }
    : null
}

export function formatReliabilityDate(date: string) {
  return dateFormat.format(Date.parse(date))
}

export function formatReliabilityPercent(percent: number) {
  return percentFormat.format(percent / 100)
}
