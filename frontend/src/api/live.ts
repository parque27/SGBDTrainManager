import { apiUrl, getJson } from './http'
import type { Clock, ClockEvent, LivePositions } from '../types/live'

export function getClock(signal?: AbortSignal) {
  return getJson<Clock>('/clock', signal)
}

export function getLivePositions(signal?: AbortSignal) {
  return getJson<LivePositions>('/live/positions', signal)
}

export function openClockEvents() {
  return new EventSource(apiUrl('/live/events'))
}

export function parseClockEvent(data: string): ClockEvent | null {
  try {
    const value: unknown = JSON.parse(data)
    if (!value || typeof value !== 'object') return null
    const event = value as Partial<ClockEvent>
    const { simulated_at, status, speed, snapshot_id } = event
    if (typeof simulated_at !== 'string' || !Number.isFinite(Date.parse(simulated_at))
      || (status !== 'playing' && status !== 'paused' && status !== 'finished')
      || typeof speed !== 'number' || !Number.isFinite(speed) || speed <= 0
      || typeof snapshot_id !== 'number' || !Number.isSafeInteger(snapshot_id)) {
      return null
    }
    return { simulated_at, status, speed, snapshot_id }
  } catch {
    return null
  }
}
