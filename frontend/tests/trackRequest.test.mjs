import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HttpError } from '../src/api/http.ts'
import { scheduleTrackRequest } from '../src/utils/trackRequest.ts'

const bbox = '2.00,41.00,2.50,42.00'
const next = '2.30,41.00,2.80,42.00'
const empty = { type: 'FeatureCollection', features: [] }
const geometry = { type: 'FeatureCollection', features: [{
  type: 'Feature', properties: { way_id: 'sample' },
  geometry: { type: 'LineString', coordinates: [[2.34, 41.5], [2.4, 41.6]] },
}] }

test('keeps the previous coverage until success and accepts a confirmed empty collection', async () => {
  let loaded = { bbox, data: geometry }
  const done = Promise.withResolvers()
  const response = Promise.withResolvers()
  const started = Promise.withResolvers()
  const cancel = scheduleTrackRequest(() => {
    started.resolve()
    return response.promise
  }, next, { current: 0 }, (coverage) => {
    loaded = coverage
    done.resolve()
  }, done.reject, 0)
  try {
    await started.promise
    assert.deepEqual(loaded, { bbox, data: geometry })
    response.resolve(empty)
    await done.promise
    assert.deepEqual(loaded, { bbox: next, data: empty })
  } finally {
    cancel()
  }
})

test('ignores a superseded response even when the network returns it after abort', async () => {
  const started = Promise.withResolvers()
  const old = Promise.withResolvers()
  const current = Promise.withResolvers()
  const results = []
  const cancel = scheduleTrackRequest((_bbox, signal) => {
    started.resolve(signal)
    return old.promise
  }, bbox, { current: 0 }, (coverage) => results.push(coverage), assert.fail, 0)
  const signal = await started.promise
  cancel()
  assert.equal(signal.aborted, true)
  const stop = scheduleTrackRequest(async () => geometry, next, { current: 0 }, (coverage) => {
    results.push(coverage)
    current.resolve()
  }, current.reject, 0)
  try {
    await current.promise
    old.resolve(empty)
    await old.promise
    assert.deepEqual(results, [{ bbox: next, data: geometry }])
  } finally {
    stop()
  }
})

test('turning off the layer cancels a debounced request before it starts', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const load = t.mock.fn()
  const cancel = scheduleTrackRequest(load, bbox, { current: 0 }, assert.fail, assert.fail)
  t.mock.timers.tick(399)
  assert.equal(load.mock.callCount(), 0)
  cancel()
  t.mock.timers.tick(1000)
  assert.equal(load.mock.callCount(), 0)
})

test('retains the Retry-After deadline when replacing or disabling the layer request', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
  const cooldown = { current: 0 }
  const rateLimit = new HttpError(429, 'Too Many Requests', 2500, null)
  const failed = Promise.withResolvers()
  const stop = scheduleTrackRequest(async () => { throw rateLimit }, bbox, cooldown, assert.fail, failed.resolve)
  t.mock.timers.tick(400)
  assert.equal(await failed.promise, rateLimit)
  assert.equal(cooldown.current, 2900)
  stop()

  const loaded = Promise.withResolvers()
  const load = t.mock.fn(async () => empty)
  const cancel = scheduleTrackRequest(load, next, cooldown, loaded.resolve, loaded.reject)
  t.mock.timers.tick(2499)
  assert.equal(load.mock.callCount(), 0)
  t.mock.timers.tick(1)
  assert.deepEqual(await loaded.promise, { bbox: next, data: empty })
  assert.equal(cooldown.current, 0)
  cancel()
})

test('reports malformed success responses and HTTP errors without replacing coverage', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const load of [
    async () => ({ type: 'FeatureCollection' }),
    async () => { throw new HttpError(500, 'Server Error', null, null) },
  ]) {
    const onError = Promise.withResolvers()
    const stop = scheduleTrackRequest(load, bbox, { current: 0 }, assert.fail, onError.resolve)
    t.mock.timers.tick(400)
    assert.ok(await onError.promise instanceof Error)
    stop()
  }
})
