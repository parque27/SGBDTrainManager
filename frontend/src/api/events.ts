import { getJson } from './http'
import type { ActiveIncidents, DetectedEvents, KnownIncidentType } from '../types/events'

export function getActiveIncidents(signal?: AbortSignal, type?: KnownIncidentType) {
  const path = type ? `/incidents/active?${new URLSearchParams({ type })}` : '/incidents/active'
  return getJson<ActiveIncidents>(path, signal)
}

export async function getDetectedEvents(signal?: AbortSignal) {
  const data = await getJson<DetectedEvents>('/incidents/detected?limit=20', signal)
  const minute = Date.parse(data.simulated_at)
  if (data.events.some(({ time }) => !(Date.parse(time) <= minute))) {
    throw new Error('Invalid detection time')
  }
  return data
}
