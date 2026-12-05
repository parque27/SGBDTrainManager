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

export interface Today {
  simulated_at: string
  day: string
  trains_now: number
  over_15_min_now: number
  distinct_trains_today: number
  active_incidents: number
}

export interface LineDelayNow {
  operator: string
  line: string
  trains: number
  avg_delay_s: number
  max_delay_s: number
}

export interface LinesNow {
  simulated_at: string
  lines: LineDelayNow[]
}
