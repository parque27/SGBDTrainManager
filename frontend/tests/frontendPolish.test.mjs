import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyTrail, isVerifiedTrail, trailForMarker, verifiedTrailHistory } from '../src/components/map/trailGeoJson.ts'
import { acceptStationActivity, presentStationActivity } from '../src/utils/stationActivity.ts'
import { trackCoverageContains, trackTolerance, trackViewport } from '../src/utils/trackBounds.ts'
import { hasAnotherTrip, observeTrain, retainedTrainObservation, selectedFeature } from '../src/utils/trainIdentity.ts'
import { formatTrainTime } from '../src/utils/trainPresentation.ts'

const start = Date.parse('2026-11-02T07:40:00Z')
const time = (minute) => new Date(start + minute * 60_000).toISOString()
const timestamp = (minute) => Date.parse(time(minute))
const rl2 = {
  train_id: 'fgc:624ddab200727612a612|1f28c4e307',
  trip_id: 'fgc:624ddab200727612a612|1f28c4e307@2026-11-02',
  operator: 'fgc', line: 'RL2', color: 'FF8000', headsign: 'Lleida', train_number: null,
  delay_s: 240, movement: 'stopped_station', lon: 0.63489, lat: 41.619838,
}
const live = (...trains) => ({ features: trains.map((properties) => ({ properties })) })
const selection = { train_id: rl2.train_id, trip_id: rl2.trip_id, cycle: 0 }

test('retains the confirmed commercial identification, without movement, delay or position', () => {
  const observation = observeTrain(rl2, time(0), 0, 3)
  assert.equal(selectedFeature(selection, 0, live()), undefined)
  assert.deepEqual(retainedTrainObservation(observation, selection, 0, 3), {
    train_id: rl2.train_id, trip_id: rl2.trip_id, operator: 'fgc', line: 'RL2', color: 'FF8000',
    headsign: 'Lleida', train_number: null, time: time(0), cycle: 0, epoch: 3,
  })
  assert.match(formatTrainTime(observation.time), /2\/11\/26.*8:40/)
})

test('an observation is scoped to the selection, trip, cycle and presentation epoch', () => {
  const observation = observeTrain(rl2, time(0), 0, 3)
  assert.equal(retainedTrainObservation(observation, null, 0, 3), null)
  assert.equal(retainedTrainObservation(observation, selection, 1, 3), null)
  assert.equal(retainedTrainObservation(observation, selection, 0, 4), null)
  assert.equal(retainedTrainObservation(observation, { ...selection, train_id: 'other' }, 0, 3), null)
  assert.equal(retainedTrainObservation(observation, { ...selection, trip_id: null }, 0, 3), null)
})

test('distinguishes a reused train ID and finds the original trip when it reappears', () => {
  const anotherTrip = { ...rl2, trip_id: 'other-trip' }
  const observation = observeTrain(rl2, time(0), 0, 3)
  assert.equal(hasAnotherTrip(selection, live()), false)
  assert.equal(hasAnotherTrip(selection, live(anotherTrip)), true)
  assert.equal(selectedFeature(selection, 0, live(anotherTrip)), undefined)
  assert.equal(retainedTrainObservation(observation, anotherTrip, 0, 3), null)
  assert.equal(selectedFeature(selection, 0, live(anotherTrip, rl2)).properties, rl2)
})

test('keeps the previous station rows and their reference until the SSE tick reaches a future result', () => {
  const old = { at: time(0), departures: [{ trip_id: 'morning' }] }
  const future = { at: time(2), departures: [{ trip_id: 'later' }] }
  let state = acceptStationActivity({}, old, timestamp(0), timestamp(0))
  state = acceptStationActivity(state, future, timestamp(1), timestamp(1))
  assert.equal(presentStationActivity(state, timestamp(1)), old)
  assert.equal(presentStationActivity(state, timestamp(2)), future)
})

test('an obsolete or malformed departure board cannot displace a presentable result', () => {
  const current = { at: time(2), departures: [] }
  const state = acceptStationActivity({}, current, timestamp(1), timestamp(2))
  assert.equal(acceptStationActivity(state, { at: time(0) }, timestamp(1), timestamp(2)), state)
  assert.equal(acceptStationActivity(state, { at: time(1) }, timestamp(1), timestamp(2)), state)
  assert.equal(acceptStationActivity(state, { at: 'invalid' }, timestamp(2), timestamp(2)), state)
  assert.equal(presentStationActivity(state, null), undefined)
})

test('promotes an explicit empty board and invalidates data across the Madrid day boundary', () => {
  const before = Date.parse('2026-11-02T22:59:00Z')
  const after = before + 60_000
  const old = { at: new Date(before).toISOString(), departures: [{ trip_id: 'night' }] }
  const empty = { at: new Date(after).toISOString(), departures: [] }
  const state = acceptStationActivity({}, old, before, before)
  assert.equal(presentStationActivity(state, after), undefined)
  const pending = acceptStationActivity(state, empty, before, before)
  assert.equal(presentStationActivity(pending, before), old)
  assert.equal(presentStationActivity(pending, after), empty)
})

const point = (minute, lon = 2 + minute / 100) => ({ time: time(minute), lon, lat: 41 })
const response = (points, minute = 0, position = [points.at(-1)?.lon ?? 2, 41]) => ({
  data: { train_id: rl2.train_id, count: points.length, points },
  minute: time(minute), position,
})
const lines = (collection) => collection.features.map(({ geometry }) => geometry.coordinates)

test('keeps verified history during a moving transition without connecting it to the new marker', () => {
  const old = response([point(-1), point(0)])
  assert.equal(trailForMarker(old, rl2.train_id, time(1), [2.01, 41]), emptyTrail)
  assert.deepEqual(lines(verifiedTrailHistory(old, rl2.train_id, time(1))), [[[1.99, 41], [2, 41]]])
  const current = response([point(-1), point(0), point(1)], 1)
  assert.deepEqual(lines(trailForMarker(current, rl2.train_id, time(1), current.position))[0].at(-1), [2.01, 41])
})

test('retained history is trimmed to the current 30 minutes and known start of the trip', () => {
  const old = response(Array.from({ length: 30 }, (_, i) => point(i - 29)))
  const history = verifiedTrailHistory(old, rl2.train_id, time(2))
  assert.equal(lines(history)[0].length, 28)
  assert.deepEqual(lines(history)[0][0], [1.73, 41])
  assert.equal(lines(verifiedTrailHistory(old, rl2.train_id, time(2), null, timestamp(-1)))[0].length, 2)
  assert.equal(verifiedTrailHistory(old, rl2.train_id, time(29)), emptyTrail)
})

test('splits explicit missing minutes and keeps adjacent carried-forward positions', () => {
  const current = response([point(-4, 1.8), point(-3, 1.8), point(-1, 1.9), point(0, 2)])
  assert.deepEqual(lines(trailForMarker(current, rl2.train_id, time(0), current.position)), [
    [[1.8, 41], [1.8, 41]], [[1.9, 41], [2, 41]],
  ])
})

test('rejects future, stale and wrong-train history, and recognizes a verified empty response', () => {
  assert.equal(isVerifiedTrail(response([point(-1)]), rl2.train_id), false)
  assert.equal(isVerifiedTrail(response([point(1)]), rl2.train_id), false)
  assert.equal(isVerifiedTrail(response([point(0)]), 'another'), false)
  const empty = response([])
  assert.equal(isVerifiedTrail(empty, rl2.train_id), true)
  assert.equal(verifiedTrailHistory(empty, rl2.train_id, time(1)), emptyTrail)
  const old = response([point(-1), point(0)])
  assert.equal(verifiedTrailHistory(old, rl2.train_id, time(-1)), emptyTrail)
})

test('full-detail rail coverage and simplified coverage are distinct for the same bounds', () => {
  const viewport = trackViewport(1.87, 41.53, 1.91, 41.56)
  const general = { bbox: viewport.expandedBbox, tolerance: '0.0002' }
  assert.equal(trackCoverageContains(general, viewport.bbox, '0.0002'), true)
  assert.equal(trackCoverageContains(general, viewport.bbox, '0'), false)
  assert.equal(trackCoverageContains({ ...general, tolerance: '0' }, viewport.bbox, '0'), true)
})

test('full detail uses a small bbox budget and zoom hysteresis', () => {
  const small = trackViewport(1.88, 41.53, 1.91, 41.55)
  const denseCity = trackViewport(2.08, 41.35, 2.21, 41.45)
  assert.equal(trackTolerance(small, 14.99), '0.0002')
  assert.equal(trackTolerance(small, 15), '0')
  assert.equal(trackTolerance(small, 14.6, '0'), '0')
  assert.equal(trackTolerance(small, 14.49, '0'), '0.0002')
  assert.equal(trackTolerance(denseCity, 15, '0'), '0.0002')
})
