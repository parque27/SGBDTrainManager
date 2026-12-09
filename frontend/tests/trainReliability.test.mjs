import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  formatReliabilityPercent, matchesReliabilityResponse, reliabilityPercentages, reliabilityPeriod,
  reliabilityQueryKey, reliabilityStartDate, reliabilityTrainNumber,
} from '../src/utils/trainReliability.ts'

const range = { first: '2026-11-01T23:00:00Z', last: '2026-11-06T22:59:00Z' }
const clock = (simulated_at, dataRange = range) => ({ simulated_at, range: dataRange })

test('only counts earlier Madrid dates and caps the initial period at four days', () => {
  const expected = [0, 1, 2, 3, 4]
  for (const [index, availableDays] of expected.entries()) {
    const refDate = `2026-11-0${index + 1}`
    const simulated = clock(`2026-11-0${index + 2}T10:00:00Z`)
    assert.deepEqual(reliabilityPeriod(simulated, undefined, 4), { availableDays, days: availableDays, refDate })
    if (availableDays) assert.equal(reliabilityStartDate(refDate, availableDays), '2026-11-02')
  }
  assert.equal(reliabilityPeriod(null, undefined, 4), null)
})

test('advances at Madrid midnight even when the UTC date has not changed', () => {
  const before = reliabilityPeriod(clock('2026-11-03T22:59:00Z'), undefined, 4)
  const after = reliabilityPeriod(clock('2026-11-03T23:00:00Z'), undefined, 4)
  assert.deepEqual(before, { availableDays: 1, days: 1, refDate: '2026-11-02' })
  assert.deepEqual(after, { availableDays: 2, days: 2, refDate: '2026-11-03' })

  const summer = clock('2026-07-01T22:00:00Z', { first: '2026-06-30T22:00:00Z', last: '2026-07-05T21:59:00Z' })
  assert.deepEqual(reliabilityPeriod(summer, undefined, 4), { availableDays: 1, days: 1, refDate: '2026-07-01' })
})

test('uses the API range or metadata and adjusts a chosen period after jumps and cycle resets', () => {
  const metadata = { days: ['2026-11-04', '2026-11-05', '2026-11-06'] }
  const latest = clock('2026-11-06T07:17:00Z')
  assert.equal(reliabilityPeriod(latest, metadata, 2).availableDays, 4)
  assert.equal(reliabilityPeriod({ simulated_at: latest.simulated_at }, metadata, 4).days, 2)
  assert.equal(reliabilityPeriod({ simulated_at: latest.simulated_at }, undefined, 4).days, 4)
  assert.equal(reliabilityPeriod(latest, metadata, 2).days, 2)
  assert.equal(reliabilityPeriod(clock('2026-11-01T23:00:00Z'), metadata, 2).days, 0)
  assert.equal(reliabilityPeriod(clock('2026-11-03T07:17:00Z'), metadata, 2).days, 1)
  assert.equal(reliabilityPeriod(latest, metadata, 2).days, 2)
  assert.equal(reliabilityPeriod(clock('2026-11-08T07:17:00Z'), metadata, 4), null)
})

test('uses compatible commercial numbers as strings with their original leading zeros', () => {
  assert.equal(reliabilityTrainNumber('renfe', '00697'), '00697')
  assert.equal(reliabilityTrainNumber('fgc', '00697'), null)
  assert.equal(reliabilityTrainNumber('fgc', null), null)
  assert.equal(reliabilityTrainNumber('renfe', ''), null)
  assert.equal(reliabilityTrainNumber('renfe', undefined), null)
})

const query = { trainNumber: '00697', days: 4, refDate: '2026-11-05' }
const response = {
  train_number: '00697', dies_analitzats: 4, ref_date: '2026-11-05', viatges: 2,
  viatges_amb_retard: 0, percentatge_retard: 0, percentatge_puntualitat: 100,
}

test('distinguishes no data from genuine zero and one hundred percent results', () => {
  assert.equal(reliabilityPercentages({ ...response, viatges: 0 }), null)
  assert.equal(reliabilityPercentages({ ...response, percentatge_retard: null }), null)
  assert.equal(reliabilityPercentages({ ...response, percentatge_puntualitat: null }), null)
  assert.deepEqual(reliabilityPercentages(response), { delayed: 0, punctual: 100 })
  assert.deepEqual(reliabilityPercentages({ ...response, percentatge_retard: 100, percentatge_puntualitat: 0 }),
    { delayed: 100, punctual: 0 })
  assert.equal(formatReliabilityPercent(12.5), '12,5\u00a0%')
})

test('distinguishes query identity and rejects an older response after any parameter changes', () => {
  assert.ok(matchesReliabilityResponse(query, response))
  assert.equal(reliabilityQueryKey({ ...query }), reliabilityQueryKey(query))
  for (const updated of [{ trainNumber: '697' }, { days: 3 }, { refDate: '2026-11-04' }]) {
    const next = { ...query, ...updated }
    assert.notEqual(reliabilityQueryKey(next), reliabilityQueryKey(query))
    assert.ok(!matchesReliabilityResponse(next, response))
  }
  assert.ok(!matchesReliabilityResponse(query, { ...response, ref_date: null }))
})
