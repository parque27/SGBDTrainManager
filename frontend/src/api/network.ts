import { getJson } from './http'
import type { DepartureBoard, Route, StationCollection, StationSuggestion, TrackGeoJson } from '../types/network'
import { DEFAULT_TRACK_TOLERANCE } from '../utils/trackBounds'
import type { TrackTolerance } from '../utils/trackBounds'

export function getRoutes(signal?: AbortSignal) {
  return getJson<Route[]>('/routes', signal)
}

export function getStations(signal?: AbortSignal) {
  return getJson<StationCollection>('/stations', signal)
}

export function autocompleteStations(q: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ q, limit: '10' })
  return getJson<StationSuggestion[]>(`/stations/autocomplete?${query}`, signal)
}

export function getTracks(bbox: string, signal?: AbortSignal, tolerance: TrackTolerance = DEFAULT_TRACK_TOLERANCE) {
  const query = new URLSearchParams({ bbox, tolerance })
  return getJson<TrackGeoJson>(`/tracks?${query}`, signal, 'application/geo+json')
}

export function getDepartures(stationId: string, signal?: AbortSignal) {
  return getJson<DepartureBoard>(`/stations/${encodeURIComponent(stationId)}/departures?limit=15`, signal)
}

export { requestErrorMessage as networkRequestError } from './http'
