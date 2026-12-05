import { getJson, requestErrorMessage } from './http.ts'
import type { Trip, TripDelays } from '../types/history'

const responseMismatch = 'La resposta del servidor no coincideix amb el viatge sol·licitat.'

async function getTripResource<T extends { trip_id: string }>(tripId: string, suffix: string, signal: AbortSignal) {
  const data = await getJson<T>(`/trips/${encodeURIComponent(tripId)}${suffix}`, signal)
  if (data?.trip_id !== tripId) throw new Error(responseMismatch)
  return data
}

export function getTrip(tripId: string, signal: AbortSignal) {
  return getTripResource<Trip>(tripId, '', signal)
}

export function getTripDelays(tripId: string, signal: AbortSignal) {
  return getTripResource<TripDelays>(tripId, '/delays', signal)
}

export function tripRequestError(error: unknown) {
  if (error instanceof Error && error.message === responseMismatch) return responseMismatch
  return requestErrorMessage(error, 'No s’ha trobat aquest viatge al registre històric (404).')
}
