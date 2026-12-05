import type { DelayPeriod, DelaySeries } from '../types/stats.ts'

const minuteMs = 60_000
const madrid = { timeZone: 'Europe/Madrid' }
const dayFormat = new Intl.DateTimeFormat('sv-SE', { ...madrid, dateStyle: 'short' })
const timeFormat = new Intl.DateTimeFormat('ca-ES', { ...madrid, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const dateFormat = new Intl.DateTimeFormat('ca-ES', { ...madrid, dateStyle: 'short', timeStyle: 'short' })
const valueFormat = new Intl.NumberFormat('ca', { maximumFractionDigits: 2 })

export function simulatedDay(time: number) {
  return Number.isFinite(time) ? dayFormat.format(time) : null
}

export function chartTickBudget(width: number, maximum: number) {
  return Math.min(maximum, Math.max(2, Math.floor((width - 72) / 58)))
}

export function formatDelayTime(time: number) {
  return timeFormat.format(time)
}

export function formatDelayDate(time: number) {
  return dateFormat.format(time)
}

export function formatDelayInterval(start: number, bucket: number, end: number) {
  const until = start + bucket
  return `${formatDelayTime(start)}–${formatDelayTime(until)}${until > end ? ' (parcial)' : ''}`
}

export function formatDelayMinutes(value: number | null) {
  return value === null ? 'Sense dades' : `${valueFormat.format(value)} min`
}

export function delaySeriesBounds(series: DelaySeries) {
  const since = Date.parse(series.since)
  const end = Date.parse(series.simulated_at)
  const day = simulatedDay(end)
  if (!day || since > end || simulatedDay(since) !== day || simulatedDay(since - minuteMs) === day
    || since % minuteMs !== 0 || !Number.isInteger(series.bucket_min)
    || series.bucket_min < 1 || series.bucket_min > 240) return null
  return { since, end, day, bucket: series.bucket_min * minuteMs }
}

export const delayMetrics = {
  average: { label: 'Retard mitjà', color: 'var(--app-accent)' },
  maximum: { label: 'Retard màxim', color: 'var(--app-warning)' },
} as const

export type DelayMetric = keyof typeof delayMetrics
export const delayMetricKeys = ['average', 'maximum'] as const satisfies readonly DelayMetric[]

export function toggleDelayMetric(visible: readonly DelayMetric[], metric: DelayMetric) {
  if (visible.length === 1 && visible.includes(metric)) return visible
  return delayMetricKeys.filter((key) => key === metric ? !visible.includes(key) : visible.includes(key))
}

export interface DelayBucket {
  time: number
  average: number | null
  maximum: number | null
}

export function visibleDelaySeries(series: DelaySeries, period: DelayPeriod, representedMinute = Infinity) {
  const bounds = delaySeriesBounds(series)
  if (!bounds) return null
  const { since, bucket } = bounds
  const end = Math.min(bounds.end, representedMinute)
  if (end < since) return null
  const duration = period === 'hour' ? 60 : period === 'three-hours' ? 180 : Infinity
  const start = Math.max(since, end - duration * minuteMs)
  const points = new Map<number, DelayBucket>()
  // Redis aligns bucket starts to the Unix epoch by default.
  const first = Math.max(Math.ceil(since / bucket), Math.floor(start / bucket)) * bucket
  for (let time = first; time <= end; time += bucket) points.set(time, { time, average: null, maximum: null })

  for (const [metric, values] of [['average', series.avg_delay], ['maximum', series.max_delay]] as const) {
    for (const value of values) {
      const point = points.get(Date.parse(value.time))
      if (point && Number.isFinite(value.delay_s)) point[metric] = value.delay_s / 60
    }
  }
  const buckets = [...points.values()]
  const latest = {
    average: buckets.findLast(({ average }) => average !== null),
    maximum: buckets.findLast(({ maximum }) => maximum !== null),
  }
  return { start, end, bucket, buckets, latest }
}
