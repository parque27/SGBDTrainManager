import type { FeatureCollection, Point } from 'geojson'
import type { LivePositions, TrainProperties } from '../../types/live'

export type TrainGeoJson = FeatureCollection<Point, TrainProperties & { markerColor: string }>

export function toTrainGeoJson(positions: LivePositions | null): TrainGeoJson {
  const features: TrainGeoJson['features'] = []

  for (const feature of positions?.features ?? []) {
    const { geometry, properties, id } = feature
    if (geometry?.type !== 'Point' || !Array.isArray(geometry.coordinates)) continue
    const [lon, lat] = geometry.coordinates
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) continue

    const color = properties.color?.trim().replace(/^#/, '') ?? ''
    features.push({
      type: 'Feature',
      id: id ?? undefined,
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: { ...properties, markerColor: /^[\da-f]{6}$/i.test(color) ? `#${color}` : '#94a3b8' },
    })
  }

  return { type: 'FeatureCollection', features }
}
