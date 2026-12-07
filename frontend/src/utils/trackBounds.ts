export const TRACKS_MIN_ZOOM = 7
export const DEFAULT_TRACK_TOLERANCE = '0.0002'
export type TrackTolerance = typeof DEFAULT_TRACK_TOLERANCE | '0'

// Keep the existing frontend request budget. The API itself accepts any legal WGS84 bbox.
const MAX_WIDTH = 12
const MAX_HEIGHT = 8
const TRACK_MARGIN = 0.25
type Bounds = [west: number, south: number, east: number, north: number]

export interface TrackViewport {
  bbox: string
  expandedBbox: string
  clipped: boolean
}

function worldShift(west: number, east: number) {
  return 360 * Math.floor((west + (east - west) / 2 + 180) / 360)
}

function hundredths(coordinate: number) {
  const scaled = coordinate * 100
  const grid = Math.round(scaled)
  // Arithmetic on wrapped longitudes or on the margin can drift across an exact grid line.
  return Math.abs(scaled - grid) < 1e-8 ? grid : scaled
}

export function normalizeTrackBounds(west: number, south: number, east: number, north: number) {
  if (![west, south, east, north].every(Number.isFinite)) return null
  const width = east - west
  const height = north - south
  if (width <= 0 || width > MAX_WIDTH || height <= 0 || height > MAX_HEIGHT) return null

  // MapLibre can display wrapped copies of the world.
  const shift = worldShift(west, east)
  const minLon = Math.max(-180, west - shift)
  const maxLon = Math.min(180, east - shift)
  const minLat = Math.max(-90, south)
  const maxLat = Math.min(90, north)
  if (minLon >= maxLon || minLat >= maxLat) return null

  // Round outward to the same grid as the backend’s bbox cache.
  const bounds = [Math.floor(hundredths(minLon)), Math.floor(hundredths(minLat)),
    Math.ceil(hundredths(maxLon)), Math.ceil(hundredths(maxLat))]
  return bounds.map((coordinate) => (coordinate / 100).toFixed(2)).join(',')
}

export function trackViewport(west: number, south: number, east: number, north: number): TrackViewport | null {
  const bbox = normalizeTrackBounds(west, south, east, north)
  if (!bbox) return null
  const lonMargin = (east - west) * TRACK_MARGIN
  const latMargin = (north - south) * TRACK_MARGIN
  const shift = worldShift(west, east)
  const expanded = normalizeTrackBounds(west - lonMargin, south - latMargin, east + lonMargin, north + latMargin)
  const fitsBudget = expanded !== null && withinTrackBudget(expanded)
  return {
    bbox,
    expandedBbox: fitsBudget ? expanded : bbox,
    // This API accepts one contiguous canonical box. A viewport crossing the date line is only partially covered.
    clipped: west - shift < -180 || east - shift > 180 || south < -90 || north > 90,
  }
}

function parseBounds(bbox: string) {
  return bbox.split(',').map(Number) as Bounds
}

function withinTrackBudget(bbox: string) {
  const [west, south, east, north] = parseBounds(bbox)
  return Math.round((east - west) * 100) <= MAX_WIDTH * 100 && Math.round((north - south) * 100) <= MAX_HEIGHT * 100
}

export function trackBoundsContain(loaded: string, viewport: string) {
  const [west, south, east, north] = parseBounds(loaded)
  const [viewWest, viewSouth, viewEast, viewNorth] = parseBounds(viewport)
  return viewWest >= west && viewSouth >= south && viewEast <= east && viewNorth <= north
}

export function trackTolerance(viewport: TrackViewport, zoom: number, previous: TrackTolerance = DEFAULT_TRACK_TOLERANCE): TrackTolerance {
  const [west, south, east, north] = parseBounds(viewport.expandedBbox)
  // Use full detail only for small requests, and keep it through small zoom reversals.
  return zoom >= (previous === '0' ? 14.5 : 15)
    && Math.round((east - west) * 100) <= 6 && Math.round((north - south) * 100) <= 5
    ? '0' : DEFAULT_TRACK_TOLERANCE
}

export function trackCoverageContains(
  loaded: { bbox: string; tolerance: TrackTolerance }, viewport: string, tolerance: TrackTolerance,
) {
  return loaded.tolerance === tolerance && trackBoundsContain(loaded.bbox, viewport)
}

export function trackBoundsOverlap(loaded: string, viewport: string) {
  const [west, south, east, north] = parseBounds(loaded)
  const [viewWest, viewSouth, viewEast, viewNorth] = parseBounds(viewport)
  return viewEast > west && viewWest < east && viewNorth > south && viewSouth < north
}
