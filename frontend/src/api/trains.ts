import { getJson, HttpError, NetworkError } from './http'
import type { Reliability, ReliabilityQuery } from '../types/history'
import type { LiveTrainDetail, TrainSearch, Trail } from '../types/live'

interface TrainSearchParams {
  train_number?: string
  q?: string
  trip_id?: string
  next_station?: string
  limit?: number
  offset?: number
}

export function searchTrains(params: TrainSearchParams, signal?: AbortSignal) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value != null) query.set(key, String(value))
  }
  return getJson<TrainSearch>(`/trains/search?${query}`, signal)
}

export function getTrain(trainId: string, signal?: AbortSignal) {
  return getJson<LiveTrainDetail>(`/trains/${encodeURIComponent(trainId)}`, signal)
}

export function getTrainTrail(trainId: string, signal?: AbortSignal) {
  return getJson<Trail>(`/trains/${encodeURIComponent(trainId)}/trail`, signal)
}

export function getTrainReliability({ trainNumber, days, refDate }: ReliabilityQuery, signal?: AbortSignal) {
  const query = new URLSearchParams({ days: String(days), ref_date: refDate })
  return getJson<Reliability>(`/trains/by-number/${encodeURIComponent(trainNumber)}/reliability?${query}`, signal)
}

export function trainRequestError(error: unknown) {
  if (error instanceof NetworkError) return 'No s’ha pogut connectar amb el servidor.'
  if (error instanceof HttpError) {
    if (error.status === 404) return 'El tren no està disponible al minut que ha consultat el servidor (404).'
    if (error.status === 429) return 'Límit de peticions assolit (429).'
    if (error.status === 503) {
      return /redis|index/i.test(error.message)
        ? 'Redis no està disponible (503).'
        : 'El directe de la simulació no està disponible (503).'
    }
  }
  return 'No s’ha pogut completar la consulta.'
}

export { requestRetryWait as trainRetryWait } from './http'
