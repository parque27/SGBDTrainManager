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
