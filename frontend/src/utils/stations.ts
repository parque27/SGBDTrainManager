import type { Province } from '../types/filters'
import type { Departure, StationCollection, StationFeature, StationGeoJson } from '../types/network'
import { formatDelay, formatTrainTime } from './trainPresentation.ts'

export const emptyStations: StationGeoJson = { type: 'FeatureCollection', features: [] }

export function validCoordinates(lon: unknown, lat: unknown): [number, number] | null {
  return typeof lon === 'number' && typeof lat === 'number'
    && Math.abs(lon) <= 180 && Math.abs(lat) <= 90 ? [lon, lat] : null
}

export function stationCoordinates(geometry: StationFeature['geometry']) {
  if (geometry?.type !== 'Point' || !Array.isArray(geometry.coordinates)) return null
  return validCoordinates(geometry.coordinates[0], geometry.coordinates[1])
}

export function stationGeoJson(collection: StationCollection): StationGeoJson {
  return {
    type: 'FeatureCollection',
    features: collection.features.flatMap(({ geometry, properties }) => {
      const coordinates = stationCoordinates(geometry)
      return coordinates ? [{
        type: 'Feature', id: properties.station_id, properties, geometry: { type: 'Point', coordinates },
      }] : []
    }),
  }
}

export function matchesStationProvince(province: string | null, filter: Province | null) {
  return filter === null || province === filter
}

export function filterStations(stations: StationGeoJson, province: Province | null): StationGeoJson {
  return province === null ? stations : {
    type: 'FeatureCollection',
    features: stations.features.filter(({ properties }) => matchesStationProvince(properties.province, province)),
  }
}

export function straightLineKm(from: readonly number[], to: readonly number[]) {
  const first = validCoordinates(from[0], from[1])
  const second = validCoordinates(to[0], to[1])
  if (!first || !second) return null
  const toRadians = Math.PI / 180
  const deltaLat = (second[1] - first[1]) * toRadians
  const deltaLon = (second[0] - first[0]) * toRadians
  const a = Math.sin(deltaLat / 2) ** 2 + Math.sin(deltaLon / 2) ** 2
    * Math.cos(first[1] * toRadians) * Math.cos(second[1] * toRadians)
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a)))
}

export function formatDeparture(departure: Pick<Departure, 'departure_time' | 'estimated' | 'delay_s'>) {
  return {
    scheduled: formatTrainTime(departure.departure_time),
    estimated: formatTrainTime(departure.estimated),
    delay: departure.delay_s === null ? 'Retard desconegut' : formatDelay(departure.delay_s),
  }
}
