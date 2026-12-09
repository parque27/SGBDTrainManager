import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getTrip, getTripDelays, tripRequestError } from '../src/api/trips.ts'
import { tripDelayPoints, tripStopStatus } from '../src/utils/tripHistory.ts'

test('preserves explicit and missing-minute gaps, null flags and negative delays', () => {
  const at = (minute) => `2026-11-05T09:0${minute}:00Z`
  const delays = [
    { time: at(4), delay_s: -90 }, { time: at(1), delay_s: null, on_time: true },
    { time: at(0), delay_s: 0 }, { time: at(5), delay_s: 180 },
  ]
  assert.deepEqual(tripDelayPoints(delays), [
    { time: Date.parse(at(0)), minutes: 0 }, { time: Date.parse(at(1)), minutes: null },
    { time: Date.parse(at(2)), minutes: null }, { time: Date.parse(at(4)), minutes: -1.5 },
    { time: Date.parse(at(5)), minutes: 3 },
  ])
})

test('handles a lone observation, a lone null, and no observations', () => {
  const time = '2026-11-05T09:00:00Z'
  assert.deepEqual(tripDelayPoints([{ time, delay_s: 30 }]), [{ time: Date.parse(time), minutes: 0.5 }])
  assert.deepEqual(tripDelayPoints([{ time, delay_s: null, on_time: false }]), [{ time: Date.parse(time), minutes: null }])
  assert.deepEqual(tripDelayPoints([]), [])
})

test('distinguishes a missing observation from the ambiguous skipped flag', () => {
  assert.equal(tripStopStatus({ observed_arrival: null, skipped: null }), 'Sense arribada observada')
  assert.equal(tripStopStatus({ observed_arrival: null, skipped: false }), 'Sense arribada observada')
  assert.equal(tripStopStatus({ observed_arrival: null, skipped: true }), 'Pas sense aturada o parada no observada')
  assert.equal(tripStopStatus({ observed_arrival: '2026-11-05T09:00:00Z', skipped: false }), null)
})

test('encodes the complete trip ID, passes the abort signal and verifies the returned identity', async (t) => {
  const id = 'fgc:001|012@2026-11-05'
  const controller = new AbortController()
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, { signal }) => {
    assert.equal(signal.aborted, false)
    return Response.json({ trip_id: id })
  })
  assert.equal((await getTrip(id, controller.signal)).trip_id, id)
  assert.equal((await getTripDelays(id, controller.signal)).trip_id, id)
  assert.deepEqual(fetch.mock.calls.map(({ arguments: [url] }) => new URL(url).pathname), [
    '/trips/fgc%3A001%7C012%402026-11-05',
    '/trips/fgc%3A001%7C012%402026-11-05/delays',
  ])
  await assert.rejects(getTrip('other', controller.signal), /no coincideix amb el viatge/)
  await assert.rejects(getTripDelays('other', controller.signal), /no coincideix amb el viatge/)
  controller.abort()
  assert.equal(fetch.mock.calls[0].arguments[1].signal.aborted, true)
})

test('distinguishes an unknown historic trip from a waitable request error', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ detail: 'Unknown trip_id' }, { status: 404 }))
  await assert.rejects(getTrip('missing', new AbortController().signal), (error) =>
    error.status === 404 && tripRequestError(error).includes('registre històric (404)'))
})
