import { chartTickBudget } from '../src/utils/delaySeries.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { delayRequest, matchesDelayRequest } from '../src/utils/delayQuery.ts'
import { delaySeriesBounds, formatDelayMinutes, formatDelayTime, simulatedDay, visibleDelaySeries } from '../src/utils/delaySeries.ts'

const since = '2026-11-05T23:00:00Z'
const point = (time, delay_s) => ({ time: `2026-11-06T${time}:00Z`, delay_s })
const series = (overrides = {}) => ({
  since, simulated_at: '2026-11-06T03:20:00Z', bucket_min: 15, filters: {}, avg_delay: [], max_delay: [], ...overrides,
})

const timestamp = (time) => Date.parse(point(time, 0).time)

test('combines unsorted and uneven series by timestamp, preserving signed values and precision', () => {
  const data = series({
    avg_delay: [point('03:15', 119), point('02:30', -30)],
    max_delay: [point('03:00', 0), point('02:30', 75)],
  })
  const { buckets, latest } = visibleDelaySeries(data, 'hour')
  assert.deepEqual(buckets.slice(-4), [
    { time: timestamp('02:30'), average: -0.5, maximum: 1.25 },
    { time: timestamp('02:45'), average: null, maximum: null },
    { time: timestamp('03:00'), average: null, maximum: 0 },
    { time: timestamp('03:15'), average: 119 / 60, maximum: null },
  ])
  assert.deepEqual(latest, { average: buckets.at(-1), maximum: buckets.at(-2) })
  assert.equal(formatDelayMinutes(null), 'Sense dades')
  assert.equal(formatDelayMinutes(0), '0 min')
  assert.equal(formatDelayMinutes(119 / 60), '1,98 min')
})

test('clips each local period to the simulated day and keeps buckets overlapping the start', () => {
  const day = visibleDelaySeries(series(), 'day')
  const threeHours = visibleDelaySeries(series(), 'three-hours')
  const hour = visibleDelaySeries(series(), 'hour')
  assert.equal(day.buckets[0].time, Date.parse(since))
  assert.equal(threeHours.start, timestamp('00:20'))
  assert.equal(threeHours.buckets[0].time, timestamp('00:15'))
  assert.equal(hour.start, timestamp('02:20'))
  assert.equal(hour.buckets[0].time, timestamp('02:15'))
  assert.deepEqual(day.latest, { average: undefined, maximum: undefined })
})

test('excludes points before local midnight and after either simulated upper limit', () => {
  const data = series({ avg_delay: [
    { time: '2026-11-05T22:45:00Z', delay_s: 9_999 },
    point('03:00', 90), point('03:15', 9_999), point('03:30', 9_999),
  ] })
  assert.equal(visibleDelaySeries(data, 'day').latest.average.time, timestamp('03:15'))
  const view = visibleDelaySeries(data, 'day', timestamp('03:05'))
  assert.equal(view.latest.average.time, timestamp('03:00'))
  assert.equal(view.latest.average.average, 1.5)
  assert.equal(view.buckets.some(({ average }) => average === 9_999 / 60), false)
})

test('validates the change of day and preserves the first minute at Madrid midnight', () => {
  const next = '2026-11-06T23:00:00Z'
  assert.equal(simulatedDay(Date.parse(since)), '2026-11-06')
  assert.equal(simulatedDay(Date.parse(next)), '2026-11-07')
  assert.equal(delaySeriesBounds(series({ simulated_at: next })), null)
  assert.equal(delaySeriesBounds(series({ since: '2026-11-06T00:00:00Z' })), null)
  const view = visibleDelaySeries(series({ since: next, simulated_at: next, avg_delay: [{ time: next, delay_s: -60 }] }), 'hour')
  assert.equal(view.start, view.end)
  assert.deepEqual(view.buckets, [{ time: Date.parse(next), average: -1, maximum: null }])
})

test('formats hours in Europe/Madrid across winter and summer', () => {
  assert.equal(formatDelayTime(Date.parse(since)), '00:00')
  assert.equal(formatDelayTime(timestamp('03:15')), '04:15')
  assert.equal(formatDelayTime(Date.parse('2026-07-01T22:15:00Z')), '00:15')
  assert.equal(simulatedDay(Date.parse('2026-07-01T22:15:00Z')), '2026-07-02')
})

test('uses one endpoint per filter identity and verifies the returned filters and bucket', () => {
  const line = delayRequest({ operator: 'renfe', line: 'AVANT EXP' }, 15)
  assert.equal(line.path, '/stats/lines/renfe/AVANT%20EXP/delay?bucket_min=15')
  assert.equal(delayRequest({ operator: 'fgc', line: 'L#é' }, 1).path, '/stats/lines/fgc/L%23%C3%A9/delay?bucket_min=1')
  assert.equal(delayRequest({ operator: 'fgc', line: 'L/1' }, 5).path, '/stats/delay?bucket_min=5&operator=fgc&line=L%2F1')
  const combined = delayRequest({ line: 'AVANT EXP', service: 'long_distance', operator: 'renfe' }, 60)
  assert.equal(combined.path, '/stats/delay?bucket_min=60&service=long_distance&operator=renfe&line=AVANT+EXP')
  assert.equal(delayRequest({ operator: 'renfe', line: 'AVANT EXP', service: 'long_distance' }, 60).path, combined.path)
  assert.ok(matchesDelayRequest(series({ bucket_min: 60, filters: combined.filters }), combined))
  assert.equal(matchesDelayRequest(series({ filters: combined.filters }), combined), false)
  assert.equal(matchesDelayRequest(series({ bucket_min: 60, filters: line.filters }), combined), false)
  assert.equal(matchesDelayRequest(series({ filters: { ...line.filters, province: 'GIRONA' } }), line), false)
  assert.equal(delayRequest({}, 15).path, '/stats/delay?bucket_min=15')
})

test('chart tick budgets follow the available width without changing series data', () => {
  assert.equal(chartTickBudget(0, 8), 2)
  assert.equal(chartTickBudget(296, 8), 3)
  assert.equal(chartTickBudget(520, 6), 6)
  assert.equal(chartTickBudget(1200, 8), 8)
})
