import type { Service } from './filters'

export type StatsOperator = 'renfe' | 'fgc'
export type DelayPeriod = 'day' | 'three-hours' | 'hour'

export interface DelayFilters {
  service?: Service
  operator?: StatsOperator
  line?: string
}

export interface DelayPoint {
  time: string
  delay_s: number
}

export interface DelaySeries {
  simulated_at: string
  since: string
  bucket_min: number
  filters: Record<string, string>
  avg_delay: DelayPoint[]
  max_delay: DelayPoint[]
}
