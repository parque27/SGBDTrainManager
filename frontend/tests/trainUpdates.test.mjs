import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderedTrainCount, toTrainGeoJson } from '../src/components/map/trainGeoJson.ts'
import { emptyTrail, trailForMarker } from '../src/components/map/trailGeoJson.ts'
import { selectedFeature, trainDetailsForMinute, trainSnapshotKey } from '../src/utils/trainIdentity.ts'
import { initialTrainFilters } from '../src/types/filters.ts'

const time = minute => new Date(Date.UTC(2026, 10, 5, 9, minute)).toISOString()
const train = { train_id: 'renfe:12', trip_id: 'trip-12', headsign: 'Mataró' }
const feature = { type: 'Feature', properties: train, geometry: { type: 'Point', coordinates: [2, 41] } }
function view(minute, features, total = features.length, filters = initialTrainFilters, epoch = 0) {
  const snapshot = { simulated_at: time(minute), snapshot_id: minute, features, total, count: features.length }
  return { snapshot, trains: toTrainGeoJson(features), matchedCount: features.length, filters, epoch }
}

test('count, total and minute advance only when the corresponding presentation has rendered', () => {
  const last = view(15, [feature], 3)
  const next = view(16, [], 0)
  const previous = { count: 1, total: 3, minute: time(15), filteredOut: false }
  assert.deepEqual(renderedTrainCount(last, last), previous)
  assert.deepEqual(renderedTrainCount(last, next), previous)
  assert.deepEqual(renderedTrainCount(next, next), { count: 0, total: 0, minute: time(16), filteredOut: false })
  assert.equal(renderedTrainCount(null, next), null)
})

test('filters and epochs invalidate the displayed count, including previously rendered zeroes', () => {
  const normal = view(15, [feature])
  const empty = { ...normal, filters: { ...initialTrainFilters, services: new Set() }, matchedCount: 0, trains: toTrainGeoJson([]) }
  assert.equal(renderedTrainCount(normal, empty), null)
  assert.deepEqual(renderedTrainCount(empty, empty), { count: 0, total: 1, minute: time(15), filteredOut: true })
  assert.equal(renderedTrainCount(empty, { ...empty, epoch: 1 }), null)
  assert.equal(renderedTrainCount(empty, { ...empty, snapshot: null }), null)
})

test('a retained snapshot resolves only the selected vehicle, journey and cycle until confirmed absence', () => {
  const previous = view(15, [feature]).snapshot
  const selection = { ...train, cycle: 4 }
  assert.equal(selectedFeature(selection, 4, previous), feature)
  assert.equal(selectedFeature(selection, 4, null), undefined)
  assert.equal(selectedFeature(selection, 4, view(16, []).snapshot), undefined)
  assert.equal(selectedFeature(selection, 5, previous), undefined)
  assert.equal(selectedFeature({ ...selection, train_id: 'other' }, 4, previous), undefined)
  assert.equal(selectedFeature({ ...selection, trip_id: 'other' }, 4, previous), undefined)
  assert.equal(selectedFeature({ ...selection, trip_id: null }, 4, previous), feature)
})

test('response keys distinguish cycle, epoch, vehicle, trip, publication and reference minute', () => {
  const s = view(15, [feature]).snapshot
  const key = trainSnapshotKey(train, s, 2, 3)
  for (const [identity, snapshot, cycle, epoch] of [
    [train, s, 1, 3], [train, s, 2, 4], [{ ...train, train_id: 'other' }, s, 2, 3],
    [{ ...train, trip_id: null }, s, 2, 3], [train, { ...s, simulated_at: time(16) }, 2, 3],
    [train, { ...s, snapshot_id: 99 }, 2, 3],
  ]) assert.notEqual(trainSnapshotKey(identity, snapshot, cycle, epoch), key)
})

test('detail enrichment requires the same known journey and minute and respects explicit nulls and zeroes', () => {
  const s = { ...train, delay_s: 0, next_station_name: null }
  const detail = { ...train, delay_s: 600, next_station_name: 'Old', speed_kmh: 42, time: time(15) }
  assert.deepEqual(trainDetailsForMinute(s, time(15), detail), { ...s, speed_kmh: 42, time: time(15) })
  for (const change of [{ train_id: 'other' }, { trip_id: null }, { trip_id: 'other' }, { time: time(14) }]) {
    assert.equal(trainDetailsForMinute(s, time(15), { ...detail, ...change }).speed_kmh, undefined)
  }
  assert.equal(trainDetailsForMinute({ ...s, trip_id: null }, time(15), detail).speed_kmh, undefined)
  assert.deepEqual(trainDetailsForMinute(train, time(16), detail), { ...train, time: time(16) })
})

test('pending trail presents only verified points within the marker window and journey boundary', () => {
  const points = [0, 27, 28, 29].map(m => ({ lon: 2 + m / 100, lat: 41, time: time(m) }))
  const data = { train_id: train.train_id, count: 4, points }
  const response = { data, minute: time(29), position: [2.29, 41] }
  const stationary = trailForMarker(response, train.train_id, time(30), [2.29, 41])
  assert.deepEqual(stationary.features[0].geometry.coordinates, points.slice(1).map(p => [p.lon, p.lat]))
  assert.equal(trailForMarker(response, train.train_id, time(30), [2.3, 41]), emptyTrail)
  const whileRendering = trailForMarker(response, train.train_id, time(28), [2.28, 41])
  // The isolated point at minute 0 cannot be joined to minute 27 across missing observations.
  assert.deepEqual(whileRendering.features[0].geometry.coordinates, points.slice(1, -1).map(p => [p.lon, p.lat]))
  assert.equal(trailForMarker(response, 'other', time(30), [2.3, 41]), emptyTrail)
  assert.equal(trailForMarker(response, train.train_id, time(31), [2.31, 41]), emptyTrail)
  assert.equal(trailForMarker(response, train.train_id, time(30), [2.3, 41], null, Date.parse(time(29))), emptyTrail)
  assert.equal(trailForMarker({ ...response, position: [3, 40] }, train.train_id, time(30), [2.3, 41]), emptyTrail)
})
