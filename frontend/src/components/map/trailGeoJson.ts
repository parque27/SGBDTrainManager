import type { FeatureCollection, LineString } from 'geojson'
import type { Trail } from '../../types/live'
import { normalizeRouteColor } from '../../utils/routeColor.ts'

export type TrainCoordinates = [number, number]
export type TrailGeoJson = FeatureCollection<LineString, { color: string }>
export type TrailResponse = { data: Trail; minute: string; position: TrainCoordinates }

export const emptyTrail: TrailGeoJson = { type: 'FeatureCollection', features: [] }
const minuteMs = 60_000
const samePosition = (a: TrainCoordinates, b: TrainCoordinates) =>
  Math.abs(a[0] - b[0]) <= 1e-6 && Math.abs(a[1] - b[1]) <= 1e-6

function anchoredSegments(
  trail: Trail,
  trainId: string,
  minute: number,
  position: TrainCoordinates,
  oldest: number,
) {
  if (trail.train_id !== trainId || !Number.isFinite(minute)) return null
  const segments: TrainCoordinates[][] = []
  let coordinates: TrainCoordinates[] = []
  let previous = -Infinity
  let lastPositionTime = -Infinity
  let last: TrainCoordinates | undefined

  for (const { lon, lat, time } of trail.points) {
    const stamp = Date.parse(time)
    // The endpoint has no snapshot ID. Reject a response that has already advanced.
    if (stamp > minute || stamp <= previous) return null
    if (!Number.isFinite(stamp) || stamp < oldest) continue
    if (stamp - previous > minuteMs && coordinates.length) {
      segments.push(coordinates)
      coordinates = []
    }
    previous = stamp
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) continue
    last = [lon, lat]
    coordinates.push(last)
    lastPositionTime = stamp
  }

  if (!trail.points.length && trail.count === 0) return []
  if (!last || lastPositionTime !== minute || !samePosition(last, position)) return null
  if (coordinates.length) segments.push(coordinates)
  return segments.filter((segment) => segment.length >= 2)
}

function trailCollection(segments: TrainCoordinates[][] | null, color?: string | null): TrailGeoJson {
  if (!segments?.length) return emptyTrail
  const lineColor = normalizeRouteColor(color) ?? '#67e8f9'
  return {
    type: 'FeatureCollection',
    features: segments.map((coordinates) => ({
      type: 'Feature',
      properties: { color: lineColor },
      geometry: { type: 'LineString', coordinates },
    })),
  }
}

export function toTrailGeoJson(
  trail: Trail, trainId: string, simulatedAt: string, position: TrainCoordinates, color?: string | null, since?: number,
): TrailGeoJson {
  const minute = Date.parse(simulatedAt)
  const oldest = Math.max(minute - 29 * minuteMs, since ?? -Infinity)
  return trailCollection(anchoredSegments(trail, trainId, minute, position, oldest), color)
}

export function isVerifiedTrail(response: TrailResponse, trainId: string, since?: number) {
  const minute = Date.parse(response.minute)
  return anchoredSegments(response.data, trainId, minute, response.position,
    Math.max(minute - 29 * minuteMs, since ?? -Infinity)) !== null
}

export function verifiedTrailHistory(
  response: TrailResponse, trainId: string, markerMinute: string, color?: string | null, since?: number,
): TrailGeoJson {
  const observed = Date.parse(response.minute)
  const current = Date.parse(markerMinute)
  if (!(observed < current)) return emptyTrail
  const oldest = Math.max(current - 29 * minuteMs, since ?? -Infinity)
  return trailCollection(anchoredSegments(response.data, trainId, observed, response.position, oldest), color)
}

export function trailForMarker(
  response: TrailResponse,
  trainId: string,
  markerMinute: string,
  position: TrainCoordinates,
  color?: string | null,
  since?: number,
): TrailGeoJson {
  const { data, minute } = response
  const delta = Date.parse(markerMinute) - Date.parse(minute)
  if (Math.abs(delta) > minuteMs) return emptyTrail
  if (delta === 0) return toTrailGeoJson(data, trainId, minute, position, color, since)
  if (delta > 0) {
    if (!samePosition(response.position, position)) return emptyTrail
    const oldest = Math.max(since ?? -Infinity, Date.parse(markerMinute) - 29 * minuteMs)
    return toTrailGeoJson(data, trainId, minute, response.position, color, oldest)
  }

  // Retain only verified history within the displayed marker's 30-minute window.
  const oldest = Math.max(since ?? -Infinity, Date.parse(markerMinute) - 29 * minuteMs)
  const verified = toTrailGeoJson(data, trainId, minute, response.position, color, oldest)
  if (!verified.features.length) return emptyTrail

  // The new trail can finish before MapLibre acknowledges the new marker.
  const points = data.points.filter(({ time }) => Date.parse(time) <= Date.parse(markerMinute))
  return toTrailGeoJson({ ...data, points }, trainId, markerMinute, position, color, oldest)
}
