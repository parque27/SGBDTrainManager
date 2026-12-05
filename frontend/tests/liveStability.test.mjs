import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canKeepTrainMarkers, toTrainGeoJson } from '../src/components/map/trainGeoJson.ts'
import { initialTrainFilters } from '../src/types/filters.ts'
import { clockTransition, isLiveSnapshot, snapshotRelation } from '../src/utils/liveSnapshot.ts'
import { filterTrainPositions } from '../src/utils/trainFilters.ts'

const clock = (minute, snapshot_id) => ({ simulated_at: `2026-11-05T07:${minute}:00Z`, snapshot_id })
const point = {
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [2, 41] },
  properties: { train_id: 'renfe:1', trip_id: 'renfe:trip', service: 'rodalies' },
}
const snapshot = (minute, id, features = [point]) => ({
  ...clock(minute, id), type: 'FeatureCollection', features, count: features.length, total: features.length,
})
const view = (data, epoch = 0, filters = initialTrainFilters) => ({
  snapshot: data, epoch, filters, trains: toTrainGeoJson(filterTrainPositions(data, filters)),
})

test('only consecutive minutes safe for continuity, including across alternate timestamp encodings', () => {
  assert.equal(clockTransition(clock('01', 10), clock('02', 20)), 'next')
  assert.equal(clockTransition(clock('01', 10), { ...clock('01', 20), simulated_at: '2026-11-05T08:01:00+01:00' }), 'same')
  assert.equal(clockTransition(clock('02', 20), clock('01', 30)), 'rewind')
  assert.equal(clockTransition(clock('01', 10), clock('06', 30)), 'jump')
})

test('late, advanced and obsolete REST snapshots are distinguished using both the minute and publication ID', () => {
  assert.equal(snapshotRelation(snapshot('01', 11), clock('02', 20), 20), 'obsolete')
  assert.equal(snapshotRelation(snapshot('03', 30), clock('02', 20), 20), 'ahead')
  assert.equal(snapshotRelation(snapshot('03', 30), clock('03', 30), 30), 'current')
  assert.equal(snapshotRelation(snapshot('03', 30), clock('04', 40), 40), 'obsolete')
  assert.equal(snapshotRelation(snapshot('01', 11), clock('01', 100), 100), 'obsolete')
  assert.equal(snapshotRelation(snapshot('01', 110), clock('01', 120), 100), 'current')
})

test('rejects invalid snapshots, while empty snapshots and trains without valid coordinates remain meaningful', () => {
  for (const invalid of [null, {}, { ...snapshot('01', 10), snapshot_id: null },
    { ...snapshot('01', 10), count: 0 }, snapshot('01', 10, [null]),
    snapshot('01', 10, [{ ...point, properties: { train_id: null } }])]) {
    assert.equal(isLiveSnapshot(invalid), false)
  }
  assert.equal(isLiveSnapshot(snapshot('01', 10, [])), true)
  const missingCoordinates = snapshot('01', 10, [{ ...point, geometry: null }])
  assert.equal(isLiveSnapshot(missingCoordinates), true)
  assert.equal(view(missingCoordinates).trains.features.length, 0)
})

test('markers can persist only across compatible presentations with nonempty drawable data', () => {
  const old = view(snapshot('01', 10))
  assert.equal(old.trains.features.length, 1)
  assert.equal(canKeepTrainMarkers(old, view(snapshot('02', 20))), true)
  assert.equal(canKeepTrainMarkers(old, view(snapshot('02', 20), 1)), false)
  assert.equal(canKeepTrainMarkers(old, view(null)), false)
  assert.equal(canKeepTrainMarkers(old, view(snapshot('02', 20, []))), false)
  const filtered = view(old.snapshot, 0, { ...initialTrainFilters, province: 'GIRONA' })
  assert.equal(filtered.trains.features.length, 0)
  assert.equal(canKeepTrainMarkers(old, filtered), false)
})
