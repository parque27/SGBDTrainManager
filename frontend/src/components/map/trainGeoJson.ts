import type { FeatureCollection, Point } from 'geojson'
import type { LivePositions, TrainProperties } from '../../types/live'
import type { TrainFilters } from '../../types/filters'
import { normalizeRouteColor } from '../../utils/routeColor.ts'

export type TrainGeoJson = FeatureCollection<Point, TrainProperties & { markerColor: string }>

export interface TrainPresentation {
  snapshot: LivePositions | null
  epoch: number
  filters: TrainFilters
  trains: TrainGeoJson
}

export function canKeepTrainMarkers(previous: TrainPresentation | null, next: TrainPresentation) {
  return Boolean(previous?.snapshot && next.snapshot && previous.epoch === next.epoch && previous.filters === next.filters
    && next.trains.features.length > 0)
}

export function toTrainGeoJson(positions: readonly LivePositions['features'][number][]): TrainGeoJson {
  const features: TrainGeoJson['features'] = []

  for (const feature of positions) {
    const { geometry, properties, id } = feature
    if (geometry?.type !== 'Point' || !Array.isArray(geometry.coordinates)) continue
    const [lon, lat] = geometry.coordinates
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) continue

    features.push({
      type: 'Feature',
      id: id ?? undefined,
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: { ...properties, markerColor: normalizeRouteColor(properties.color) ?? '#94a3b8' },
    })
  }

  return { type: 'FeatureCollection', features }
}
