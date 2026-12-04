import { useEffect, useState } from 'react'
import { HttpError, NetworkError } from '../api/http'
import { getClock, getLivePositions, openClockEvents, parseClockEvent } from '../api/live'
import { getHealth, getMetadata } from '../api/system'
import type { Clock, ClockEvent, LivePositions } from '../types/live'
import type { Health, Metadata } from '../types/system'
import { trainTrailStarts } from '../utils/trainIdentity'

type Connection = 'loading' | 'connected' | 'reconnecting'
type ConnectionIssue = 'backend' | 'redis' | 'unavailable' | 'rate-limit' | 'stream'

interface LiveState {
  connection: Connection
  issue: ConnectionIssue | null
  clock: Clock | null
  positions: LivePositions | null
  cycle: number
  trailStarts: ReturnType<typeof trainTrailStarts> | null
}

const initialState: LiveState = {
  connection: 'loading',
  issue: null,
  clock: null,
  positions: null,
  cycle: 0,
  trailStarts: null,
}

function retryDelay(error: unknown, failures: number) {
  const backoff = Math.min(30_000, 1000 * 2 ** Math.min(failures, 5))
  if (!(error instanceof HttpError)) return backoff

  // The current cross-origin API doesn't expose its Retry-After header.
  return Math.max(backoff, error.retryAfterMs ?? (error.status === 429 ? 60_000 : 0))
}

function getIssue(error: unknown, health: Health | null): ConnectionIssue {
  if (error instanceof NetworkError) return 'backend'
  if (error instanceof HttpError) {
    if (error.status === 429) return 'rate-limit'
    if (error.status === 503 && (health?.redis.ok === false || /redis/i.test(error.message))) {
      return 'redis'
    }
    return 'unavailable'
  }
  return 'stream'
}

export function useLiveSimulation() {
  const [live, setLive] = useState(initialState)
  const [health, setHealth] = useState<Health | null>(null)
  const [metadata, setMetadata] = useState<Metadata | null>(null)

  useEffect(() => {
    const lifetime = new AbortController()
    let stopAttempt: (() => void) | undefined
    let reconnectTimer: number | undefined
    let metadataTimer: number | undefined
    let failures = 0
    let cycle = 0
    let lastClockMinute: number | undefined
    let lastSnapshot: LivePositions | null = null
    let trailStarts: LiveState['trailStarts'] = null
    let trailDiscontinuity = false

    async function loadMetadata(attempts = 0) {
      try {
        const data = await getMetadata(lifetime.signal)
        if (!lifetime.signal.aborted) setMetadata(data)
      } catch (error) {
        if (!lifetime.signal.aborted) {
          metadataTimer = window.setTimeout(
            () => void loadMetadata(attempts + 1),
            retryDelay(error, attempts),
          )
        }
      }
    }

    async function connect() {
      const controller = new AbortController()
      const { signal } = controller
      let diagnosis: Health | null = null
      let source: EventSource | undefined
      let watchdog: number | undefined
      let clock: Clock | undefined
      let minuteStartId = 0
      let receivedEvent = false
      let fetchingPositions = false
      let positions: LivePositions | null = null
      let pending: LivePositions | null = null

      stopAttempt = () => {
        controller.abort()
        source?.close()
        window.clearTimeout(watchdog)
      }

      function reconnect(issue: ConnectionIssue, error?: unknown) {
        if (signal.aborted) return
        stopAttempt?.()
        setLive({ ...initialState, connection: 'reconnecting', issue, cycle })
        reconnectTimer = window.setTimeout(() => void connect(), retryDelay(error, failures++))
      }

      function publish() {
        if (!receivedEvent || !clock) return
        const minute = Date.parse(clock.simulated_at)
        if (lastClockMinute !== undefined && minute !== lastClockMinute) {
          if (minute < lastClockMinute) cycle++
          if (minute - lastClockMinute !== 60_000) trailDiscontinuity = true
        }
        lastClockMinute = minute
        if (positions) {
          failures = 0
          if (positions !== lastSnapshot) {
            const gap = lastSnapshot && minute - Date.parse(lastSnapshot.simulated_at)
            trailStarts = trainTrailStarts(
              positions.features.map(({ properties }) => properties),
              trailStarts,
              minute,
              trailDiscontinuity || (gap !== null && gap !== 0 && gap !== 60_000),
            )
            trailDiscontinuity = false
            lastSnapshot = positions
          }
        }
        setLive({ connection: 'connected', issue: null, clock, positions, cycle, trailStarts })
      }

      function matchesMinute(data: LivePositions, current: Clock) {
        return data.simulated_at === current.simulated_at && data.snapshot_id >= minuteStartId
      }

      async function syncPositions() {
        if (!clock || fetchingPositions || positions || pending || signal.aborted) return

        const requestedMinute = minuteStartId
        fetchingPositions = true
        try {
          const data = await getLivePositions(signal)
          if (signal.aborted) return

          if (matchesMinute(data, clock)) {
            positions = data
            publish()
          } else if (data.snapshot_id > clock.snapshot_id) {
            // Redis can advance before the corresponding SSE message arrives.
            pending = data
          } else if (requestedMinute === minuteStartId) {
            reconnect('stream')
          }
        } catch (error) {
          reconnect(getIssue(error, diagnosis), error)
        } finally {
          fetchingPositions = false
        }

        // If SSE advanced while REST was in flight, request only the latest minute.
        if (requestedMinute !== minuteStartId) void syncPositions()
      }

      function waitForEvent(event?: ClockEvent) {
        window.clearTimeout(watchdog)
        // Paused replay republishes every 30 s. At ×1, playing can take 60 s per minute.
        const timeout = !event ? 12_000 : event.status === 'playing'
          ? Math.max(45_000, 60_000 / event.speed + 15_000)
          : 75_000
        watchdog = window.setTimeout(() => reconnect('stream'), timeout)
      }

      void getHealth(signal).then((data) => {
        if (signal.aborted) return
        diagnosis = data
        setHealth(data)
        if (!data.redis.ok) reconnect('redis')
      }).catch(() => {
        // /clock and SSE independently determine whether live data is available.
      })

      try {
        clock = await getClock(signal)
        if (signal.aborted) return
        minuteStartId = clock.snapshot_id
        void syncPositions()
        source = openClockEvents()
        waitForEvent()

        source.onmessage = ({ data }: MessageEvent<string>) => {
          if (signal.aborted || !clock) return
          const event = parseClockEvent(data)
          if (!event || event.snapshot_id < clock.snapshot_id) return

          const previousMinute = clock.simulated_at
          if (event.simulated_at !== previousMinute) {
            positions = null
            minuteStartId = event.snapshot_id
          }
          clock = { ...clock, ...event, published_at: event.snapshot_id === clock.snapshot_id
            ? clock.published_at : undefined }

          if (pending && matchesMinute(pending, clock)) {
            positions = pending
            pending = null
          } else if (pending && (pending.snapshot_id <= event.snapshot_id
            || Date.parse(event.simulated_at) < Date.parse(previousMinute))) {
            pending = null
          }

          receivedEvent = true
          waitForEvent(event)
          publish()
          void syncPositions()
        }

        source.onerror = (event) => {
          // A named SSE error from this backend specifically signals Redis Pub/Sub failure.
          reconnect(event instanceof MessageEvent ? 'redis' : 'stream')
        }
      } catch (error) {
        reconnect(getIssue(error, diagnosis), error)
      }
    }

    // Let Strict Mode clean up its first effect before starting network activity.
    const startTimer = window.setTimeout(() => {
      void loadMetadata()
      void connect()
    }, 0)

    return () => {
      lifetime.abort()
      stopAttempt?.()
      window.clearTimeout(startTimer)
      window.clearTimeout(reconnectTimer)
      window.clearTimeout(metadataTimer)
    }
  }, [])

  return { ...live, health, metadata }
}
