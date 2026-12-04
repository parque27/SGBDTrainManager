export type KnownIncidentType = 'cancellation' | 'alert' | 'unexpected_stop'

export interface Incident {
  incident_id: string
  type: string
  operator: string | null
  route_id: string | null
  line: string | null
  trip_id: string | null
  train_id: string | null
  station_id: string | null
  station_name: string | null
  start: string | null
  end: string | null
  details: string | null
}

export interface ActiveIncidents {
  simulated_at: string
  count: number
  incidents: Incident[]
}

export interface DetectedEvent {
  id: string
  type: string
  train: string | null
  trip: string | null
  line: string | null
  delay_s: number | null
  time: string
}

export interface DetectedEvents {
  simulated_at: string
  count: number
  events: DetectedEvent[]
}

export type IncidentsTab = 'active' | 'detected'

export interface IncidentResource<T> {
  data?: T
  stale: boolean
  error?: unknown
  retryAt?: number
}
