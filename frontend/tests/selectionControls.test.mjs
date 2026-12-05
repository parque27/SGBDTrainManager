import assert from 'node:assert/strict'
import { test } from 'node:test'
import { delayMetricKeys, toggleDelayMetric } from '../src/utils/delaySeries.ts'
import { matchesKnownTrip } from '../src/utils/trainIdentity.ts'

test('matches a selected search result only with the same known journey and vehicle', () => {
  const selection = { train_id: 'renfe:1', trip_id: 'renfe:trip@2026-11-05' }
  assert.equal(matchesKnownTrip(selection, { ...selection }), true)
  assert.equal(matchesKnownTrip(selection, { ...selection, train_id: 'renfe:2' }), false)
  assert.equal(matchesKnownTrip(selection, { ...selection, trip_id: 'renfe:trip@2026-11-04' }), false)
  assert.equal(matchesKnownTrip(selection, { ...selection, trip_id: null }), false)
  assert.equal(matchesKnownTrip({ ...selection, trip_id: null }, { ...selection, trip_id: null }), false)
})

test('each chart metric can be displayed on its own and the last metric stays active', () => {
  assert.deepEqual(toggleDelayMetric(delayMetricKeys, 'average'), ['maximum'])
  assert.deepEqual(toggleDelayMetric(delayMetricKeys, 'maximum'), ['average'])
  assert.deepEqual(toggleDelayMetric(['average'], 'average'), ['average'])
  assert.deepEqual(toggleDelayMetric(['maximum'], 'maximum'), ['maximum'])
  assert.deepEqual(toggleDelayMetric(['maximum'], 'average'), delayMetricKeys)
})
