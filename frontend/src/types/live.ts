export interface ClockEvent {
  simulated_at: string
  status: 'playing' | 'paused' | 'finished'
  speed: number
  snapshot_id: number
}

export interface Clock extends ClockEvent {
  range: { first: string; last: string }
  published_at?: string | null
}

export interface LiveTrain {
  train_id: string
  trip_id?: string | null
  train_number?: string | null
  headsign?: string | null
  line?: string | null
  operator?: string | null
  service?: string | null
  color?: string | null
  lat?: number | null
  lon?: number | null
  delay_s?: number | null
  speed_kmh?: number | null
  movement?: string | null
  station?: string | null
  station_name?: string | null
  next_station?: string | null
  next_station_name?: string | null
  province?: string | null
}

export type TrainProperties = LiveTrain

export interface LivePositions {
  type: 'FeatureCollection'
  features: {
    type: 'Feature'
    id?: string | null
    geometry: { type: 'Point'; coordinates: number[] } | null
    properties: TrainProperties
  }[]
  simulated_at: string
  snapshot_id: number
  count: number
  total: number
}

export interface TrainSearch {
  simulated_at: string | null
  total: number
  trains: LiveTrain[]
}

export interface LiveTrainDetail extends LiveTrain {
  time?: string | null
}

export interface TrailPoint {
  lon: number
  lat: number
  time: string
}

export interface Trail {
  train_id: string
  count: number
  points: TrailPoint[]
}
