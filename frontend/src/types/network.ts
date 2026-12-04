import type { Feature, FeatureCollection, LineString, Point } from 'geojson'

export interface Route {
  route_id: string
  operator: string | null
  service: string | null
  short_name: string | null
  long_name: string | null
  color: string | null
}

export interface StationProperties {
  station_id: string
  operator: string | null
  code: string | null
  name: string | null
  municipality: string | null
  province: string | null
  interchange_id: string | null
}

export type StationFeature = Omit<Feature<Point | null, StationProperties>, 'id'> & { id?: string | null }
export type StationCollection = Omit<FeatureCollection<Point, StationProperties>, 'features'> & {
  features: StationFeature[]
}
export type StationGeoJson = FeatureCollection<Point & { coordinates: [number, number] }, StationProperties>

export interface StationSuggestion {
  station_id: string
  name: string
  operator: string | null
}

export type TrackGeoJson = FeatureCollection<LineString, {
  way_id: string
  name: string | null
  railway: string | null
  usage: string | null
  gauge: string | null
  electrified: string | null
  maxspeed_kmh: number | null
}>

export interface Departure {
  trip_id: string
  stop_sequence: number
  train_number: string | null
  headsign: string | null
  line: string | null
  color: string | null
  operator: string | null
  service: string | null
  departure_time: string
  delay_s: number | null
  estimated: string
}

export interface DepartureBoard {
  station_id: string
  station_name: string | null
  at: string
  mode: 'live' | 'history'
  departures: Departure[]
}

export type StationTab = 'departures' | 'approaching'
