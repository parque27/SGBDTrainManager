import type { FeatureCollection, LineString } from 'geojson'
import type { Trail } from '../../types/live'
import { normalizeRouteColor } from '../../utils/routeColor.ts'

export type TrainCoordinates = [number, number]
export type TrailGeoJson = FeatureCollection<LineString, { color: string }>

export const emptyTrail: TrailGeoJson = { type: 'FeatureCollection', features: [] }

export function toTrailGeoJson(
  trail: Trail,
  trainId: string,
  simulatedAt: string,
  position: TrainCoordinates,
  color?: string | null,
  since?: number,
): TrailGeoJson {
  if (trail.train_id !== trainId) return emptyTrail
  const minute = Date.parse(simulatedAt)
  const oldest = Math.max(minute - 29 * 60_000, since ?? -Infinity)
  const coordinates: TrainCoordinates[] = []
  let previous = -Infinity
  let lastPositionTime = -Infinity

  for (const { lon, lat, time } of trail.points) {
    const stamp = Date.parse(time)
    // The endpoint has no snapshot ID. Reject a response that has already advanced.
    if (stamp > minute || stamp <= previous) return emptyTrail
    if (!Number.isFinite(stamp) || stamp < oldest) continue
    previous = stamp
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) continue
    coordinates.push([lon, lat])
    lastPositionTime = stamp
  }

  const last = coordinates.at(-1)
  if (coordinates.length < 2 || !last || lastPositionTime !== minute
    || Math.abs(last[0] - position[0]) > 1e-6 || Math.abs(last[1] - position[1]) > 1e-6) return emptyTrail

  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: { color: normalizeRouteColor(color) ?? '#67e8f9' },
      geometry: { type: 'LineString', coordinates },
    }],
  }
}

export function trailForMarker(
  response: { data: Trail; minute: string; position: TrainCoordinates },
  trainId: string,
  markerMinute: string,
  position: TrainCoordinates,
  color?: string | null,
  since?: number,
): TrailGeoJson {
  const { data, minute } = response
  const delta = Date.parse(markerMinute) - Date.parse(minute)
  if (Math.abs(delta) > 60_000) return emptyTrail
  if (delta === 0) return toTrailGeoJson(data, trainId, minute, position, color, since)
  if (delta > 0) {
    if (Math.abs(response.position[0] - position[0]) > 1e-6
      || Math.abs(response.position[1] - position[1]) > 1e-6) return emptyTrail
    const oldest = Math.max(since ?? -Infinity, Date.parse(markerMinute) - 29 * 60_000)
    return toTrailGeoJson(data, trainId, minute, response.position, color, oldest)
  }

  // Retain only verified history within the displayed marker's 30-minute window.
  const oldest = Math.max(since ?? -Infinity, Date.parse(markerMinute) - 29 * 60_000)
  const verified = toTrailGeoJson(data, trainId, minute, response.position, color, oldest)
  if (!verified.features.length) return emptyTrail

  // The new trail can finish before MapLibre acknowledges the new marker.
  const points = data.points.filter(({ time }) => Date.parse(time) <= Date.parse(markerMinute))
  return toTrailGeoJson({ ...data, points }, trainId, markerMinute, position, color, oldest)
}
