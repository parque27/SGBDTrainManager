import type { Map } from 'maplibre-gl'
import type { StationGeoJson, TrackGeoJson } from '../../types/network'
import { TRACKS_MIN_ZOOM } from '../../utils/trackBounds'

export const TRACKS = 'rail-tracks'
export const STATIONS = 'rail-stations'
export const STATION_NAMES = 'rail-station-names'
export const SELECTED_STATION = 'selected-rail-station'

const emptyTracks: TrackGeoJson = { type: 'FeatureCollection', features: [] }

export function addNetworkLayers(map: Map, stations: StationGeoJson, tracks = emptyTracks) {
  map.addSource(TRACKS, { type: 'geojson', data: tracks })
  map.addLayer({
    id: TRACKS, type: 'line', source: TRACKS, minzoom: TRACKS_MIN_ZOOM, layout: { visibility: 'none' },
    paint: {
      'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.9, 15, 2],
      'line-opacity': 0.7,
    },
  })
  map.addSource(STATIONS, { type: 'geojson', data: stations })
  map.addLayer({
    id: STATIONS, type: 'circle', source: STATIONS,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2, 10, 3.5, 16, 5],
      'circle-stroke-width': 1.5,
    },
  })
  map.addLayer({
    id: SELECTED_STATION, type: 'circle', source: STATIONS,
    paint: { 'circle-radius': 8, 'circle-opacity': 0, 'circle-stroke-width': 2 },
  })
  map.addLayer({
    id: STATION_NAMES, type: 'symbol', source: STATIONS, minzoom: 11,
    layout: {
      'text-field': ['coalesce', ['get', 'name'], ''],
      'text-font': ['Noto Sans Regular'],
      'text-size': 12,
      'text-anchor': 'top',
      'text-offset': [0, 0.65],
      'text-padding': 4,
    },
    paint: { 'text-halo-width': 1.5 },
  })
}

export function setStationVisibility(map: Map, visible: boolean) {
  for (const layer of [STATIONS, SELECTED_STATION, STATION_NAMES]) {
    map.setLayoutProperty(layer, 'visibility', visible ? 'visible' : 'none')
  }
}

export function highlightStation(map: Map, stationId: string | null) {
  map.setFilter(SELECTED_STATION, ['==', ['get', 'station_id'], stationId ?? ''])
}
