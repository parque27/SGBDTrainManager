import type { ExpressionSpecification, Map } from 'maplibre-gl'
import type { ColorTheme } from '../../hooks/useTheme'
import { STATIONS, STATION_NAMES, TRACKS, SELECTED_STATION } from './networkLayers'

export const mapColors = {
  dark: {
    land: '#1b2731', water: '#091925', river: '#30536a', park: '#20322e', urban: '#25323d',
    building: '#384550', minor: '#3e4a55', major: '#4b5660', border: '#78899c',
    labels: '#aebfce', city: '#eef7fb', rail: '#71879a', track: '#a1b5c5',
    station: '#1b2731', stationBorder: '#e2e8f0', selectedStation: '#fbbf24',
    selection: '#22d3ee', trailOutline: '#09121a',
  },
  light: {
    land: '#edf0e9', water: '#c4dbe8', river: '#89aebf', park: '#dce8da', urban: '#e0e5e3',
    building: '#c6ced0', minor: '#aebbc4', major: '#98a7af', border: '#627480',
    labels: '#475564', city: '#192a3c', rail: '#657a87', track: '#425f75',
    station: '#fafcff', stationBorder: '#364e63', selectedStation: '#8a4c08',
    selection: '#086f86', trailOutline: '#223445',
  },
} as const

const capitals = ['Barcelona', 'Girona', 'Tarragona', 'Lleida']

export function prioritizeCities(map: Map) {
  const layer = map.getLayer('place_city')
  if (!layer) return
  const filter: ExpressionSpecification = ['in', ['get', 'name'], ['literal', capitals]]
  map.addLayer({
    id: 'rail-reference-cities', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place',
    minzoom: 5, maxzoom: 15,
    filter: ['all', ['==', ['get', 'class'], 'city'], filter],
    layout: {
      'text-field': ['coalesce', ['get', 'name:ca'], ['get', 'name']],
      'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 5, 11, 10, 15],
      'text-anchor': 'bottom', 'text-offset': [0, -0.9],
    },
  })
  for (const id of ['place_city', 'place_city_large']) {
    if (!map.getLayer(id)) continue
    const original = map.getLayoutProperty(id, 'text-field')
    if (typeof original === 'string' || Array.isArray(original)) {
      map.setLayoutProperty(id, 'text-field', ['case', filter, '', original])
    }
    map.setLayoutProperty(id, 'icon-image', undefined)
  }
}

export function paintMapTheme(map: Map, theme: ColorTheme) {
  const colors = mapColors[theme]
  function paint(ids: readonly string[], property: Parameters<Map['setPaintProperty']>[1], value: string | number) {
    for (const id of ids) {
      if (map.getLayer(id)) map.setPaintProperty(id, property, value)
    }
  }

  paint(['background'], 'background-color', colors.land)
  paint(['water'], 'fill-color', colors.water)
  paint(['waterway'], 'line-color', colors.river)
  paint(['landcover_wood', 'landuse_park'], 'fill-color', colors.park)
  if (map.getLayer('landcover_wood')) map.setPaintProperty('landcover_wood', 'fill-pattern', undefined)
  paint(['landuse_residential', 'road_area_pier', 'aeroway-area'], 'fill-color', colors.urban)
  paint(['building'], 'fill-color', colors.building)
  paint(['building'], 'fill-outline-color', colors.building)
  paint(['highway_minor', 'highway_path'], 'line-color', colors.minor)
  paint(['highway_minor', 'highway_path'], 'line-opacity', 0.4)
  paint(['highway_major_inner', 'highway_major_subtle', 'highway_motorway_inner',
    'highway_motorway_subtle', 'aeroway-runway', 'aeroway-taxiway', 'road_pier'], 'line-color', colors.major)
  paint(['highway_major_casing', 'highway_motorway_casing', 'aeroway-runway-casing'], 'line-color', colors.land)
  paint(['boundary_state', 'boundary_country_z0-4', 'boundary_country_z5-'], 'line-color', colors.border)
  paint(['boundary_state'], 'line-opacity', 0.5)
  for (const id of ['boundary_country_z0-4', 'boundary_country_z5-']) {
    if (map.getLayer(id)) {
      map.setPaintProperty(id, 'line-opacity', ['case', ['==', ['get', 'maritime'], 1], 0.19, 0.88])
      map.setPaintProperty(id, 'line-width', ['interpolate', ['linear'], ['zoom'], 5, 1, 15, 2])
    }
  }
  paint(['railway', 'railway_minor', 'railway_transit'], 'line-color', colors.rail)
  paint(['railway_dashline', 'railway_minor_dashline', 'railway_transit_dashline'], 'line-color', colors.land)

  for (const { id } of map.getStyle().layers) {
    if (!id.startsWith('place_') && !id.startsWith('highway_name') && id !== 'water_name') continue
    paint([id], 'text-color', id.startsWith('place_city') ? colors.city : colors.labels)
    paint([id], 'text-halo-color', id === 'water_name' ? colors.water : colors.land)
    paint([id], 'text-halo-width', 1.25)
    if (id.startsWith('place_')) paint([id], 'icon-opacity', 0)
  }
  paint(['rail-reference-cities', STATION_NAMES], 'text-color', colors.city)
  paint(['rail-reference-cities', STATION_NAMES], 'text-halo-color', colors.land)
  paint(['rail-reference-cities'], 'text-halo-width', 1.6)
  paint([TRACKS], 'line-color', colors.track)
  paint([STATIONS], 'circle-color', colors.station)
  paint([STATIONS], 'circle-stroke-color', colors.stationBorder)
  paint([SELECTED_STATION], 'circle-stroke-color', colors.selectedStation)
  paint(['selected-live-train'], 'circle-stroke-color', colors.selection)
  paint(['live-train-trail-outline'], 'line-color', colors.trailOutline)
}
