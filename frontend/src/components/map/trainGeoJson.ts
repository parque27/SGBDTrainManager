import type { FeatureCollection, Point } from 'geojson'
import type { LivePositions, TrainProperties } from '../../types/live'
import type { TrainFilters } from '../../types/filters'
import { normalizeRouteColor } from '../../utils/routeColor.ts'

export const neutralTrainColor = '#94a3b8'

function isDark(color: string) {
  const value = Number.parseInt(color.slice(1), 16)
  const red = value >> 16
  const green = (value >> 8) & 255
  const blue = value & 255
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue < 92
}

export type TrainGeoJson = FeatureCollection<Point, TrainProperties & { markerColor: string; markerDark: boolean }>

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

    const markerColor = normalizeRouteColor(properties.color) ?? neutralTrainColor
    features.push({
      type: 'Feature',
      id: id ?? undefined,
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: { ...properties, markerColor, markerDark: isDark(markerColor) },
    })
  }

  return { type: 'FeatureCollection', features }
}
