import type { ClockEvent, LivePositions } from '../types/live'

export function isLiveSnapshot(value: unknown): value is LivePositions {
  if (!value || typeof value !== 'object') return false
  const { type, simulated_at, snapshot_id, features, count, total } = value as LivePositions
  return type === 'FeatureCollection' && typeof simulated_at === 'string' && Number.isFinite(Date.parse(simulated_at))
    && Number.isSafeInteger(snapshot_id) && snapshot_id >= 0
    && Array.isArray(features) && count === features.length && Number.isSafeInteger(total) && total >= count
    && features.every((feature) => feature?.type === 'Feature'
      && typeof feature.properties?.train_id === 'string' && feature.properties.train_id.length > 0
      && (feature.properties.trip_id == null || typeof feature.properties.trip_id === 'string'))
}

export function clockTransition(previous: ClockEvent, next: ClockEvent) {
  const delta = Date.parse(next.simulated_at) - Date.parse(previous.simulated_at)
  if (delta < 0) return 'rewind'
  if (delta === 0) return 'same'
  return delta === 60_000 ? 'next' : 'jump'
}

export function snapshotRelation(data: LivePositions, clock: ClockEvent, minuteStartId: number) {
  if (Date.parse(data.simulated_at) === Date.parse(clock.simulated_at) && data.snapshot_id >= minuteStartId) {
    return 'current'
  }
  return data.snapshot_id > clock.snapshot_id ? 'ahead' : 'obsolete'
}
