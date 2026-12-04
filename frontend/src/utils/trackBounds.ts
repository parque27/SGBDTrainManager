export const TRACKS_MIN_ZOOM = 7

export function normalizeTrackBounds(west: number, south: number, east: number, north: number) {
  if (![west, south, east, north].every(Number.isFinite)) return null
  const width = east - west
  const height = north - south
  if (width <= 0 || width > 12 || height <= 0 || height > 8) return null

  // MapLibre can display wrapped copies of the world.
  const shift = 360 * Math.floor(((west + east) / 2 + 180) / 360)
  const minLon = Math.max(-180, west - shift)
  const maxLon = Math.min(180, east - shift)
  const minLat = Math.max(-90, south)
  const maxLat = Math.min(90, north)
  if (minLon >= maxLon || minLat >= maxLat) return null

  // Round outward to the same grid as the backend's bbox cache.
  return [Math.floor(minLon * 100), Math.floor(minLat * 100), Math.ceil(maxLon * 100), Math.ceil(maxLat * 100)]
    .map((coordinate) => (coordinate / 100).toFixed(2)).join(',')
}
