export interface ReliabilityQuery {
  trainNumber: string
  days: number
  refDate: string
}

export interface Reliability {
  train_number: string
  dies_analitzats: number
  viatges: number
  viatges_amb_retard: number
  percentatge_retard: number | null
  percentatge_puntualitat: number | null
  ref_date: string | null
}
export interface TripStop {
  stop_sequence: number
  station_id: string | null
  station_name: string | null
  lon: number | null
  lat: number | null
  arrival_time: string | null
  departure_time: string | null
  observed_arrival: string | null
  delay_s: number | null
  skipped: boolean | null
}

export interface Trip {
  trip_id: string
  operator: string | null
  route_id: string | null
  line: string | null
  service: string | null
  color: string | null
  service_date: string | null
  train_number: string | null
  headsign: string | null
  direction_id: number | null
  shape_id: string | null
  stops: TripStop[]
  stops_observed: number
  last_delay_s: number | null
}

export interface TripDelay {
  time: string
  delay_s: number | null
  source: string | null
  on_time: boolean | null
}

export interface TripDelays {
  trip_id: string
  count: number
  delays: TripDelay[]
}
