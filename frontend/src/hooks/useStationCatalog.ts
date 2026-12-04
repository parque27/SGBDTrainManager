import { useMemo } from 'react'
import { getStations } from '../api/network'
import { emptyStations, stationGeoJson } from '../utils/stations'
import { useTrainResource } from './useTrainResource'

function loadStations(_: string, signal: AbortSignal) {
  return getStations(signal)
}

export function useStationCatalog(enabled: boolean, attempt: number) {
  const resource = useTrainResource(loadStations, 'stations', enabled ? String(attempt) : null)
  const data = resource?.data
  const catalog = useMemo(() => data ? stationGeoJson(data) : emptyStations, [data])
  const byId = useMemo(() => new Map(data?.features.map((station) => [station.properties.station_id, station])), [data])
  return { catalog, byId, loaded: Boolean(resource?.data), error: resource?.error, retryAt: resource?.retryAt }
}
