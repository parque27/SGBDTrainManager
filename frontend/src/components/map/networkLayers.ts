import type { GeoJSONSource, Map } from 'maplibre-gl'
import type { StationGeoJson, TrackGeoJson } from '../../types/network'

export const TRACKS = 'rail-tracks'
export const STATIONS = 'rail-stations'
export const STATION_NAMES = 'rail-station-names'
const SELECTED_STATION = 'selected-rail-station'

export const emptyTracks: TrackGeoJson = { type: 'FeatureCollection', features: [] }

export function addNetworkLayers(map: Map) {
  map.addSource(TRACKS, { type: 'geojson', data: emptyTracks })
  map.addLayer({
    id: TRACKS, type: 'line', source: TRACKS, layout: { visibility: 'none' },
    paint: {
      'line-color': '#a1a1aa',
      'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.9, 15, 2],
      'line-opacity': 0.7,
    },
  })
  map.addSource(STATIONS, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  map.addLayer({
    id: STATIONS, type: 'circle', source: STATIONS,
    paint: {
      'circle-color': '#101b26',
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2, 10, 3.5, 16, 5],
      'circle-stroke-width': 1.5,
      'circle-stroke-color': '#e2e8f0',
    },
  })
  map.addLayer({
    id: SELECTED_STATION, type: 'circle', source: STATIONS,
    paint: { 'circle-radius': 8, 'circle-opacity': 0, 'circle-stroke-color': '#fbbf24', 'circle-stroke-width': 2 },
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
    paint: { 'text-color': '#e2e8f0', 'text-halo-color': '#0f172a', 'text-halo-width': 1.5 },
  })
}

export function updateTrackLayer(map: Map, data: TrackGeoJson, visible: boolean) {
  map.setLayoutProperty(TRACKS, 'visibility', visible ? 'visible' : 'none')
  void map.getSource<GeoJSONSource>(TRACKS)?.setData(data)
}

export function updateStationLayers(map: Map, data: StationGeoJson, visible: boolean) {
  for (const layer of [STATIONS, SELECTED_STATION, STATION_NAMES]) {
    map.setLayoutProperty(layer, 'visibility', visible ? 'visible' : 'none')
  }
  void map.getSource<GeoJSONSource>(STATIONS)?.setData(data)
}

export function highlightStation(map: Map, stationId: string | null) {
  map.setFilter(SELECTED_STATION, ['==', ['get', 'station_id'], stationId ?? ''])
}
