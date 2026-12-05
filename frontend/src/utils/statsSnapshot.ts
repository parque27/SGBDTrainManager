import type { LinesNow, Today } from '../types/stats.ts'
import { simulatedDay } from './delaySeries.ts'

export function statsMinute(value: unknown) {
  if (typeof value !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:00(?:\.0+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return NaN
  const date = Date.parse(`${value.slice(0, 10)}T00:00:00Z`)
  if (!Number.isFinite(date) || new Date(date).toISOString().slice(0, 10) !== value.slice(0, 10)) return NaN
  const timestamp = Date.parse(value)
  return timestamp
}

export function statsSnapshotRelation(timestamp: number, minute: number, day: string) {
  if (!Number.isFinite(timestamp)) return 'invalid'
  if (timestamp < minute) return 'behind'
  if (simulatedDay(timestamp) !== day) return 'other-day'
  return timestamp === minute ? 'current' : 'ahead'
}

function isCount(value: number) {
  return Number.isSafeInteger(value) && value >= 0
}

export function validToday(data: Today) {
  return Boolean(data && simulatedDay(statsMinute(data.simulated_at)) === data.day
    && isCount(data.trains_now) && isCount(data.over_15_min_now)
    && isCount(data.distinct_trains_today) && isCount(data.active_incidents))
}

export function validLines(data: LinesNow) {
  if (!Array.isArray(data?.lines)) return false
  const keys = new Set<string>()
  return data.lines.every((row) => {
    if (!row || typeof row.operator !== 'string' || typeof row.line !== 'string' || !row.line.trim()
      || !isCount(row.trains) || !Number.isFinite(row.avg_delay_s) || !Number.isSafeInteger(row.max_delay_s)) return false
    const key = JSON.stringify([row.operator, row.line])
    if (keys.has(key)) return false
    keys.add(key)
    return true
  })
}
