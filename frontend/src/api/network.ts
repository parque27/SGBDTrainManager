import { getJson, HttpError, NetworkError } from './http'
import type { DepartureBoard, Route, StationCollection, StationSuggestion, TrackGeoJson } from '../types/network'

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

export function getTracks(bbox: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ bbox, tolerance: '0.0002' })
  return getJson<TrackGeoJson>(`/tracks?${query}`, signal, 'application/geo+json')
}

export function getDepartures(stationId: string, signal?: AbortSignal) {
  return getJson<DepartureBoard>(`/stations/${encodeURIComponent(stationId)}/departures?limit=15`, signal)
}

export function networkRequestError(error: unknown) {
  if (error instanceof NetworkError) return 'No s’ha pogut connectar amb el servidor.'
  if (error instanceof HttpError) {
    if (error.status === 404) return 'El recurs no s’ha trobat (404).'
    if (error.status === 422) return 'El servidor ha rebutjat els paràmetres de la consulta (422).'
    if (error.status === 429) return 'Límit de peticions assolit (429).'
    if (error.status === 503) return 'El recurs no està disponible temporalment (503).'
  }
  return 'No s’ha pogut completar la consulta.'
}
