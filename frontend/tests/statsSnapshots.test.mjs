import assert from 'node:assert/strict'
import { test } from 'node:test'
import { delayedShare, formatRankedDelay, formatStatsCount, lineCatalogInfo, rankedLines } from '../src/utils/statsPresentation.ts'
import { statsMinute, statsSnapshotRelation, validLines, validToday } from '../src/utils/statsSnapshot.ts'

const clock = '2026-11-02T03:56:00Z'
const day = '2026-11-02'
const today = {
  simulated_at: clock, day, trains_now: 37, over_15_min_now: 0, distinct_trains_today: 83, active_incidents: 8,
}
const zeros = { ...today, trains_now: 0, distinct_trains_today: 0, active_incidents: 0 }
const row = (operator, line, trains, avg_delay_s, max_delay_s) => ({ operator, line, trains, avg_delay_s, max_delay_s })
const lines = Object.freeze([
  row('renfe', 'R1', 2, 8.82, 200),
  row('fgc', 'R1', 1, 8.84, 150),
  row('renfe', 'R10', 2, 8.82, 420),
  row('fgc', 'S2', 4, -11.2, -2),
  row('other', 'X', 5, 120, 300),
])

test('validates daily counters without replacing absent data with zero', () => {
  assert.equal(validToday(today), true)
  assert.equal(validToday(zeros), true)
  assert.equal(validToday({ ...today, active_incidents: undefined }), false)
  assert.equal(validToday({ ...today, trains_now: -1 }), false)
  assert.equal(validToday({ ...today, day: '2026-11-01' }), false)
  assert.equal(validToday(null), false)
})

test('formats daily estimates and calculates delayed share from a single valid denominator', () => {
  assert.equal(formatStatsCount(1210, true), '≈ 1.210')
  assert.equal(formatStatsCount(0, true), '≈ 0')
  assert.equal(delayedShare({ ...today, over_15_min_now: 1 }).percent.replace(/\s/g, ''), '2,7%')
  assert.deepEqual(delayedShare(zeros), { inconsistent: false, percent: null, fraction: null, remaining: 0 })
  assert.deepEqual(delayedShare({ ...zeros, over_15_min_now: 2 }), { inconsistent: true, percent: null, fraction: null, remaining: null })
  assert.deepEqual(delayedShare({ ...today, over_15_min_now: 38 }), { inconsistent: true, percent: null, fraction: null, remaining: null })
})

test('requires a valid zoned minute and compares snapshots at Madrid midnight', () => {
  const before = statsMinute('2026-11-02T23:59:00+01:00')
  const after = statsMinute('2026-11-02T23:00:00Z')
  assert.equal(after - before, 60_000)
  assert.equal(statsSnapshotRelation(before, before, day), 'current')
  assert.equal(statsSnapshotRelation(before - 60_000, before, day), 'behind')
  assert.equal(statsSnapshotRelation(before, before - 60_000, day), 'ahead')
  assert.equal(statsSnapshotRelation(after, before, day), 'other-day')
  assert.equal(statsSnapshotRelation(before, after, '2026-11-03'), 'behind')
  assert.equal(statsSnapshotRelation(NaN, before, day), 'invalid')
  for (const invalid of ['2026-11-02T03:56:00', '2026-11-02T03:56:42Z', '2026-02-30T03:56:00Z', '2026-11-02T24:00:00Z', null]) {
    assert.equal(Number.isNaN(statsMinute(invalid)), true)
  }
  assert.equal(validToday({ ...today, simulated_at: '2026-11-02T23:00:00Z', day: '2026-11-03' }), true)
})

test('ranks original numeric values for each sort and retains both operators and unknown operators', () => {
  assert.deepEqual(rankedLines(lines, '', 'avg_delay_s'), [lines[4], lines[1], lines[0], lines[2], lines[3]])
  assert.deepEqual(rankedLines(lines, '', 'max_delay_s'), [lines[2], lines[4], lines[0], lines[1], lines[3]])
  assert.deepEqual(rankedLines(lines, '', 'trains'), [lines[4], lines[3], lines[0], lines[2], lines[1]])
  assert.deepEqual(rankedLines(lines, 'renfe', 'trains'), [lines[0], lines[2]])
  assert.deepEqual(rankedLines(lines, 'fgc', 'trains'), [lines[3], lines[1]])
  assert.deepEqual(rankedLines(lines, 'unknown', 'trains'), [])
  assert.deepEqual(rankedLines([], '', 'trains'), [])
  assert.equal(lines[0].operator, 'renfe')
})

test('checks line rows, retaining empty lists, decimal and signed delays, and distinct operator identities', () => {
  assert.equal(validLines({ simulated_at: clock, lines }), true)
  assert.equal(validLines({ simulated_at: clock, lines: [] }), true)
  assert.equal(validLines({ simulated_at: clock, lines: [...lines, lines[0]] }), false)
  assert.equal(validLines({ simulated_at: clock, lines: [{ ...lines[0], avg_delay_s: null }] }), false)
  assert.equal(validLines({ simulated_at: clock, lines: [{ ...lines[0], line: '' }] }), false)
  assert.equal(validLines(null), false)
  assert.equal(formatRankedDelay(-72), '-1,2 min')
  assert.equal(formatRankedDelay(-2), '-0,033 min')
  assert.equal(formatRankedDelay(8.82), '0,1 min')
  assert.equal(formatRankedDelay(213123), '3.552,1 min')
})

test('resolves catalog identity independently from color ambiguity', () => {
  const route = (operator, short_name, color) => ({ operator, short_name, color })
  const routes = [route('renfe', 'R1', '#aabbcc'), route('renfe', 'R1', 'AABBCC'), route('fgc', 'R1', '123456')]
  assert.deepEqual(lineCatalogInfo(routes, lines[0]), { color: '#aabbcc', evolution: { operator: 'renfe', lineKey: '["renfe","R1"]' } })
  assert.deepEqual(lineCatalogInfo(routes, lines[1]), { color: '#123456', evolution: { operator: 'fgc', lineKey: '["fgc","R1"]' } })
  const conflict = lineCatalogInfo([...routes, route('renfe', 'R1', '123456')], lines[0])
  assert.equal(conflict.color, null)
  assert.equal(conflict.evolution.operator, 'renfe')
  assert.deepEqual(lineCatalogInfo(routes, lines[4]), { color: null, evolution: null })
})

test('the expanded delay share uses both counts from the same snapshot', () => {
  const snapshot = { ...today, trains_now: 20, over_15_min_now: 5 }
  assert.deepEqual({ ...delayedShare(snapshot), percent: undefined }, {
    inconsistent: false, percent: undefined, fraction: 0.25, remaining: 15,
  })
  assert.equal(delayedShare({ ...snapshot, over_15_min_now: 0 }).fraction, 0)
  assert.equal(delayedShare({ ...snapshot, over_15_min_now: 20 }).remaining, 0)
})
