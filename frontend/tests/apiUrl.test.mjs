import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apiUrl } from '../src/api/http.ts'

test('joins REST paths without changing encoded identifiers or queries', () => {
  assert.equal(apiUrl('/trips/a%2Fb?limit=1', 'https://example.test/base///'), 'https://example.test/base/trips/a%2Fb?limit=1')
})

test('joins the clock stream to a same-origin prefix or the development default', () => {
  assert.equal(apiUrl('live/events', '/api/'), '/api/live/events')
  assert.equal(apiUrl('/live/events'), 'http://127.0.0.1:8080/live/events')
})
