import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyTrail, toTrailGeoJson } from '../src/components/map/trailGeoJson.ts'
import { matchesTrain, sameTrainMinute, trainTrailStarts } from '../src/utils/trainIdentity.ts'
import { formatDelay, formatMovement, formatSpeed, formatTrainTime } from '../src/utils/trainPresentation.ts'

test('formats unknown, punctual, early and delayed measurements distinctly', () => {
  assert.equal(formatDelay(null), 'No disponible')
  assert.equal(formatDelay(0), 'Puntual')
  assert.equal(formatDelay(-65), '1 min 5 s d’avançament')
  assert.equal(formatDelay(120), '2 min de retard')
  assert.equal(formatSpeed(0), '0 km/h')
  assert.equal(formatSpeed(null), 'No disponible')
  assert.equal(formatMovement('stopped_station'), 'Aturat en estació')
  assert.equal(formatMovement('stopped_line'), 'Aturat en via')
  assert.equal(formatMovement('moving'), 'En moviment')
  assert.equal(formatMovement(null), 'No disponible')
  assert.match(formatTrainTime('2026-11-06T07:17:00Z'), /8:17/)
})

test('matches a known trip only and compares timezone-equivalent response times', () => {
  const identity = { train_id: 'renfe:00697', trip_id: 'trip-one' }
  assert.ok(matchesTrain(identity, { ...identity }))
  assert.ok(matchesTrain({ train_id: 'renfe:00697' }, identity))
  assert.ok(!matchesTrain(identity, { ...identity, trip_id: 'trip-two' }))
  assert.ok(!matchesTrain(identity, { ...identity, trip_id: null }))
  assert.ok(!matchesTrain(identity, { ...identity, train_id: 'fgc:00697' }))
  assert.ok(sameTrainMinute('2026-11-06T07:17:00Z', '2026-11-06T08:17:00+01:00'))
  assert.ok(!sameTrainMinute(null, '2026-11-06T08:17:00Z'))
})

test('bounds trails when an ID changes trips, reappears, or crosses a jump', () => {
  const train = { train_id: 'renfe:00697', trip_id: 'trip-one' }
  const first = trainTrailStarts([train], null, 0, false)
  const next = trainTrailStarts([train], first, 60_000, false)
  const changed = trainTrailStarts([{ ...train, trip_id: 'trip-two' }], next, 120_000, false)
  const missing = trainTrailStarts([], changed, 180_000, false)
  const reappeared = trainTrailStarts([train], missing, 240_000, false)
  const rewound = trainTrailStarts([train], reappeared, 60_000, true)
  assert.equal(first.get(train.train_id).since, undefined)
  assert.equal(next.get(train.train_id).since, undefined)
  assert.equal(changed.get(train.train_id).since, 120_000)
  assert.equal(reappeared.get(train.train_id).since, 240_000)
  assert.equal(rewound.get(train.train_id).since, 60_000)
})

const points = [
  { time: '2026-11-06T07:15:00Z', lon: 2, lat: 41 },
  { time: '2026-11-06T07:16:00Z', lon: 3, lat: 41 },
  { time: '2026-11-06T07:17:00Z', lon: 4, lat: 41 },
]
const trail = { train_id: 'renfe:00697', count: points.length, points }
const time = points.at(-1).time

test('anchors a trail to the current train position and respects the journey boundary', () => {
  const feature = toTrailGeoJson(trail, trail.train_id, time, [4, 41], 'F2F5F5', Date.parse(points[1].time)).features[0]
  assert.deepEqual(feature.geometry.coordinates, [[3, 41], [4, 41]])
  assert.equal(feature.properties.color, '#F2F5F5')
  assert.equal(toTrailGeoJson(trail, 'other-train', time, [4, 41]), emptyTrail)
  assert.equal(toTrailGeoJson(trail, trail.train_id, time, [4.1, 41]), emptyTrail)
  assert.equal(toTrailGeoJson(trail, trail.train_id, time, [4, 41], null, Date.parse(time)), emptyTrail)
  assert.equal(toTrailGeoJson(trail, trail.train_id, points[1].time, [3, 41]), emptyTrail)
  assert.equal(toTrailGeoJson(trail, trail.train_id, '2026-11-06T07:18:00Z', [4, 41]), emptyTrail)
})

test('skips invalid positions and never emits a single-point or unordered line', () => {
  const invalid = { ...trail, points: [points[0], { ...points[1], lon: 181 }, points[2]] }
  const feature = toTrailGeoJson(invalid, trail.train_id, time, [4, 41]).features[0]
  assert.deepEqual(feature.geometry.coordinates, [[2, 41], [4, 41]])
  assert.equal(feature.properties.color, '#67e8f9')
  assert.equal(toTrailGeoJson({ ...trail, points: [points[2]] }, trail.train_id, time, [4, 41]), emptyTrail)
  assert.equal(toTrailGeoJson({ ...trail, points: [...points].reverse() }, trail.train_id, time, [4, 41]), emptyTrail)
})
