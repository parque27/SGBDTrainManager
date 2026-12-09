import assert from 'node:assert/strict'
import { test } from 'node:test'
import { filterStations, formatDeparture, stationCoordinates, stationGeoJson, straightLineKm } from '../src/utils/stations.ts'
import { normalizeTrackBounds, trackBoundsContain, trackBoundsOverlap, trackViewport } from '../src/utils/trackBounds.ts'

test('normalizes visible bounds outward and deduplicates nearby boxes', () => {
  const box = '2.10,41.30,2.26,41.46'
  assert.equal(normalizeTrackBounds(2.101, 41.301, 2.251, 41.451), box)
  assert.equal(normalizeTrackBounds(2.102, 41.302, 2.258, 41.458), box)
  assert.equal(normalizeTrackBounds(362.101, 41.301, 362.251, 41.451), box)
  assert.equal(normalizeTrackBounds(-1.005, -90.15, 2.102, -89.934), '-1.01,-90.00,2.11,-89.93')
})

test('rejects invalid, empty and oversized bounds and clips at the antimeridian', () => {
  assert.equal(normalizeTrackBounds(NaN, 41, 3, 42), null)
  assert.equal(normalizeTrackBounds(2, 41, Infinity, 42), null)
  assert.equal(normalizeTrackBounds(3, 41, 2, 42), null)
  assert.equal(normalizeTrackBounds(2, 41, 2, 42), null)
  assert.equal(normalizeTrackBounds(2, 91, 3, 92), null)
  assert.equal(normalizeTrackBounds(-180, -30, 180, 40), null)
  assert.equal(normalizeTrackBounds(179.5, 40, 180.25, 41), '179.50,40.00,180.00,41.00')
})

test('validates station points and filters only by province, preserving operator-specific identities', () => {
  const feature = (id, province, geometry) => ({
    type: 'Feature', id, properties: { station_id: id, province, name: 'Estació', interchange_id: 'same' }, geometry,
  })
  const point = (...coordinates) => ({ type: 'Point', coordinates })
  const catalog = stationGeoJson({
    type: 'FeatureCollection',
    features: [
      feature('renfe:01', 'BARCELONA', point(2.14, 41.38)),
      feature('fgc:01', 'BARCELONA', point(2.14, 41.38)),
      feature('fgc:02', null, point(1.71, 41.63)),
      feature('fgc:03', 'LLEIDA', point(0.7, 41.6)),
      feature('invalid', 'LLEIDA', point(2, 140)),
      feature('missing', null, null),
      feature('line', null, { type: 'LineString', coordinates: [[2, 41], [3, 42]] }),
    ],
  })
  const ids = (collection) => collection.features.map(({ id }) => id)
  assert.deepEqual(stationCoordinates(point(2.14, 41.38)), [2.14, 41.38])
  assert.equal(stationCoordinates(null), null)
  assert.deepEqual(catalog.features[0].geometry.coordinates, [2.14, 41.38])
  assert.deepEqual(ids(filterStations(catalog, 'BARCELONA')), ['renfe:01', 'fgc:01'])
  assert.deepEqual(ids(filterStations(catalog, 'LLEIDA')), ['fgc:03'])
  assert.deepEqual(ids(filterStations(catalog, null)), ['renfe:01', 'fgc:01', 'fgc:02', 'fgc:03'])
})

test('calculates straight-line distances in kilometres and preserves unknown locations', () => {
  const km = straightLineKm([2, 41], [2, 42])
  assert.ok(Math.abs(km - 111.195) < 0.01)
  assert.equal(straightLineKm([2, 42], [2, 41]), km)
  assert.equal(straightLineKm([2, 41], [2, 41]), 0)
  assert.ok(straightLineKm([179.9, 0], [-179.9, 0]) < 23)
  assert.equal(straightLineKm([2, 41], [NaN, 41]), null)
  assert.equal(straightLineKm([181, 41], [2, 41]), null)
})

test('formats departures in Madrid across midnight and distinguishes unknown from punctual', () => {
  const common = { departure_time: '2026-07-14T21:59:00Z', estimated: '2026-07-14T22:04:00Z' }
  const delayed = formatDeparture({ ...common, delay_s: 300 })
  assert.match(delayed.scheduled, /14\/7\/26.*23:59/)
  assert.match(delayed.estimated, /15\/7\/26.*0:04/)
  assert.equal(delayed.delay, '5 min de retard')
  const unknown = formatDeparture({ ...common, estimated: common.departure_time, delay_s: null })
  assert.equal(unknown.scheduled, unknown.estimated)
  assert.equal(unknown.delay, 'Retard desconegut')
  assert.equal(formatDeparture({ ...common, delay_s: 0 }).delay, 'Puntual')
  assert.equal(formatDeparture({ ...common, delay_s: -60 }).delay, '1 min d’avançament')
})

test('expands visible bounds by 25% per side and reuses coverage for contained pans and zooms', () => {
  const viewport = trackViewport(2, 41, 2.4, 41.8)
  assert.deepEqual(viewport, { bbox: '2.00,41.00,2.40,41.80', expandedBbox: '1.90,40.80,2.50,42.00', clipped: false })
  assert.ok(trackBoundsContain(viewport.expandedBbox, trackViewport(2.07, 41.1, 2.47, 41.9).bbox))
  assert.ok(trackBoundsContain(viewport.expandedBbox, trackViewport(2.07, 41.1, 2.27, 41.5).bbox))
  assert.ok(trackBoundsContain(viewport.expandedBbox, viewport.expandedBbox))
  const outside = trackViewport(2.2, 41, 2.6, 41.8).bbox
  assert.equal(trackBoundsContain(viewport.expandedBbox, outside), false)
  assert.equal(trackBoundsOverlap(viewport.expandedBbox, outside), true)
  assert.equal(trackBoundsOverlap(viewport.expandedBbox, '2.50,41.00,3.00,41.80'), false)
})

test('falls back to the original viewport near request limits including outward rounding', () => {
  for (const coords of [[0, 40, 10, 44], [1, 38, 5, 45], [0.002, 40, 8.002, 44], [0.001, 38, 12.001, 46]]) {
    const view = trackViewport(...coords)
    assert.ok(view)
    assert.equal(view.expandedBbox, view.bbox)
  }
  assert.equal(trackViewport(-8, 41, 8, 42), null)
  assert.equal(trackViewport(0, 41, 1, 50), null)
})

test('supports equivalent wrapped worlds and flags clipped viewport coverage', () => {
  const viewport = trackViewport(2, 41, 2.4, 41.8)
  assert.deepEqual(trackViewport(362, 41, 362.4, 41.8), viewport)
  assert.deepEqual(trackViewport(-358, 41, -357.6, 41.8), viewport)
  const clipped = trackViewport(179.5, 40, 180.25, 41)
  assert.equal(clipped.clipped, true)
  assert.ok(trackBoundsContain(clipped.expandedBbox, clipped.bbox))
  assert.equal(clipped.expandedBbox.split(',')[2], '180.00')
  assert.equal(trackViewport(2, 89.95, 3, 90.01).clipped, true)
  assert.equal(trackViewport(2, NaN, 3, 42), null)
})
