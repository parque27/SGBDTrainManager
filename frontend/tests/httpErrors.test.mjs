import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getJson, hasControlCharacters, HttpError, NetworkError, requestErrorMessage, requestRetryWait } from '../src/api/http.ts'

const failure = (status, detail, retryAfterMs = null) => new HttpError(status, detail, retryAfterMs, { detail })

test('matches the backend control-character rule and accepts punctuation, accents and train identifiers', () => {
  for (const code of [0, 9, 10, 31, 127]) assert.equal(hasControlCharacters(String.fromCharCode(code)), true)
  for (const value of [" L’Hospitalet de Llobregat ", 'Plaça d’Espanya', 'renfe:00123|456@2026-11-05', '\u0080']) {
    assert.equal(hasControlCharacters(value), false)
  }
})

test('classifies connection, timeout, HTTP validation, missing resource, rate limit and other failures', () => {
  assert.match(requestErrorMessage(new NetworkError(new TypeError())), /connectar/)
  assert.match(requestErrorMessage(new NetworkError(new DOMException('', 'TimeoutError'))), /trigat massa/)
  assert.equal(requestErrorMessage(failure(404, ''), 'Tren fora de circulació'), 'Tren fora de circulació')
  assert.match(requestErrorMessage(failure(404, '')), /recurs no s’ha trobat/)
  assert.match(requestErrorMessage(failure(422, '')), /paràmetres introduïts no són vàlids/)
  assert.match(requestErrorMessage(failure(429, '')), /Límit de peticions/)
  assert.match(requestErrorMessage(failure(500, 'internal details')), /\(500\)/)
})

test('a Redis query error, missing index and an explicitly unavailable Redis receive distinct messages', () => {
  assert.match(requestErrorMessage(failure(503, 'Redis could not answer this request.')), /respondre a aquesta consulta/)
  assert.match(requestErrorMessage(failure(503, 'The search index idx:trains does not exist yet (the replay creates it on start): error')), /índex de cerca/)
  assert.match(requestErrorMessage(failure(503, 'Redis is not available: live data cannot be read right now.')), /Redis no està disponible/)
  assert.match(requestErrorMessage(failure(503, 'Unrecognized error mentioning Redis and index')), /El servei no està disponible/)
})

test('retains the retry header and fallback policy, and propagates intentional aborts intact', async (t) => {
  assert.equal(requestRetryWait(failure(429, '')), 60_000)
  assert.equal(requestRetryWait(failure(503, '')), 5_000)
  assert.equal(requestRetryWait(failure(422, '')), null)
  const controller = new AbortController()
  t.mock.method(globalThis, 'fetch', async (_url, { signal }) => {
    signal.throwIfAborted()
    return new Response('{"detail":"Busy"}', { status: 429, headers: { 'Retry-After': '8' } })
  })
  await assert.rejects(getJson('/test'), (error) => requestRetryWait(error) === 8_000)
  controller.abort()
  await assert.rejects(getJson('/test', controller.signal), (error) => error === controller.signal.reason)
})
