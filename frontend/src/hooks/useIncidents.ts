import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { getActiveIncidents, getDetectedEvents } from '../api/events'
import { requestRetryWait } from '../api/http'
import type { IncidentResource, IncidentsTab } from '../types/events'
import { acceptIncidentSnapshot, presentIncidentSnapshot } from '../utils/incidents'

type IncidentSnapshot = { simulated_at: string }
type SnapshotLoader<T> = (signal: AbortSignal) => Promise<T>

// A resource's Retry-After still applies if its tab is reopened or the clock reconnects.
const retryAt: Record<IncidentsTab, number> = { active: 0, detected: 0 }

function useIncidentResource<T extends IncidentSnapshot>(
  resource: IncidentsTab, load: SnapshotLoader<T>, minute: number | null, cycle: number, epoch: number, suspended = false,
): IncidentResource<T> {
  const enabled = minute !== null
  const scope = useMemo(() => ({ enabled, cycle, epoch }), [enabled, cycle, epoch])
  const [result, setResult] = useState<{ scope: typeof scope; data?: T; previous?: T; error?: unknown; retryAt?: number }>()
  const wake = useRef<(() => void) | null>(null)
  const currentMinute = useEffectEvent((requestScope: typeof scope) => requestScope === scope ? minute : null)

  const isSuspended = useEffectEvent(() => suspended)

  useEffect(() => {
    if (!scope.enabled) return
    const controller = new AbortController()
    const { signal } = controller
    let timer: number | undefined
    let inFlight = false
    let attemptedMinute: number | null = null
    let receivedMinute: number | null = null
    let behindAt: number | null = null
    let nextAttempt = 0

    function schedule() {
      const current = currentMinute(scope)
      if (isSuspended() || signal.aborted || inFlight || timer !== undefined || current === null
        || current === attemptedMinute || (receivedMinute !== null && receivedMinute >= current)) return
      timer = window.setTimeout(() => {
        timer = undefined
        void refresh()
      }, Math.max(0, retryAt[resource] - Date.now(), nextAttempt - Date.now()))
    }

    async function refresh() {
      const requested = currentMinute(scope)
      if (isSuspended() || signal.aborted || requested === null) return
      inFlight = true
      attemptedMinute = requested
      try {
        const data = await load(signal)
        if (signal.aborted || currentMinute(scope) === null) return
        const timestamp = Date.parse(data.simulated_at)
        if (!Number.isFinite(timestamp)) throw new Error('Invalid simulation time')
        if (timestamp < requested) {
          // The clock and resource can briefly disagree. Retry once for this minute.
          if (behindAt === requested) throw new Error('Incident snapshot behind the clock')
          behindAt = requested
          attemptedMinute = null
          nextAttempt = Date.now() + 1000
          return
        }

        // A REST response may precede its SSE tick. Keep it until the clock catches up.
        receivedMinute = timestamp
        nextAttempt = 0
        setResult((previous) => {
          const current = previous?.scope === scope ? previous : undefined
          return { scope, ...acceptIncidentSnapshot(current ?? {}, data) }
        })
      } catch (error) {
        if (signal.aborted || currentMinute(scope) === null) return
        const wait = requestRetryWait(error)
        if (wait !== null) {
          retryAt[resource] = Date.now() + Math.max(1000, wait)
          attemptedMinute = null
        }
        setResult((previous) => ({
          scope, error, retryAt: wait === null ? undefined : retryAt[resource],
          data: previous?.scope === scope ? previous.data : undefined,
          previous: previous?.scope === scope ? previous.previous : undefined,
        }))
      } finally {
        inFlight = false
        schedule()
      }
    }

    wake.current = schedule
    schedule()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      wake.current = null
    }
  }, [scope, resource, load])

  useEffect(() => {
    wake.current?.()
  }, [minute, suspended])

  const current = scope.enabled && result?.scope === scope ? result : undefined
  const data = presentIncidentSnapshot(current ?? {}, minute)
  const timestamp = data ? Date.parse(data.simulated_at) : NaN
  return {
    data,
    stale: Boolean(data && (timestamp !== minute || current?.error)),
    error: current?.error,
    retryAt: current?.retryAt,
  }
}

export function useIncidents(enabled: boolean, detectedVisible: boolean, simulatedAt: string | null, cycle: number, detectedCovered = false, epoch = 0) {
  const timestamp = simulatedAt ? Date.parse(simulatedAt) : NaN
  const minute = enabled && Number.isFinite(timestamp) ? timestamp : null
  const active = useIncidentResource('active', getActiveIncidents, minute, cycle, epoch)
  const detected = useIncidentResource('detected', getDetectedEvents, detectedVisible ? minute : null, cycle, epoch, detectedCovered)
  return { active, detected }
}
