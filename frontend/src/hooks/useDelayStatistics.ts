import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { requestRetryWait } from '../api/http'
import { getDelaySeries } from '../api/stats'
import type { DelayFilters, DelaySeries } from '../types/stats'
import { delayRequest, matchesDelayRequest } from '../utils/delayQuery'
import { delaySeriesBounds, simulatedDay } from '../utils/delaySeries'

interface DelayResult {
  scope: object
  data?: DelaySeries
  error?: unknown
  retrying?: boolean
}

export function useDelayStatistics(expanded: boolean, simulatedAt: string | null, cycle: number,
  { service, operator, line }: DelayFilters, bucket: number) {
  const minute = simulatedAt ? Date.parse(simulatedAt) : NaN
  const day = simulatedDay(minute)
  const enabled = expanded && day !== null
  const scope = useMemo(() => ({ enabled, day, cycle, request: delayRequest({ service, operator, line }, bucket) }),
    [enabled, day, cycle, service, operator, line, bucket])
  const [result, setResult] = useState<DelayResult>()
  const wake = useRef<(() => void) | null>(null)
  // Preserve the cooldown across filters, folds and reconnects.
  const retry = useRef({ at: 0, failures: 0 })
  const readMinute = useEffectEvent((requestScope: typeof scope) => requestScope === scope ? minute : NaN)

  useEffect(() => {
    if (!scope.enabled) return
    const controller = new AbortController()
    let inFlight = false
    let timer: number | undefined
    let attemptedMinute: number | undefined
    let retriedMinute: number | undefined
    let pending: { data: DelaySeries; time: number; waitedAt: number } | undefined

    function schedule() {
      const current = readMinute(scope)
      if (controller.signal.aborted || !Number.isFinite(current)) return
      if (pending) {
        if (current === pending.waitedAt) return
        if (current === pending.time) {
          attemptedMinute = current
          setResult({ scope, data: pending.data })
        }
        pending = undefined
      }
      if (inFlight || timer !== undefined || current === attemptedMinute) return
      timer = window.setTimeout(() => {
        timer = undefined
        void refresh()
      }, Math.max(0, retry.current.at - Date.now()))
    }

    async function refresh() {
      const requested = readMinute(scope)
      if (controller.signal.aborted || !Number.isFinite(requested) || requested === attemptedMinute) return
      attemptedMinute = requested
      inFlight = true
      try {
        const data = await getDelaySeries(scope.request, controller.signal)
        const current = readMinute(scope)
        if (controller.signal.aborted || !Number.isFinite(current)) return
        const bounds = delaySeriesBounds(data)
        if (!bounds || !matchesDelayRequest(data, scope.request) || bounds.end < requested
          || !Array.isArray(data.avg_delay) || !Array.isArray(data.max_delay)) {
          throw new Error('Invalid delay series context')
        }
        retry.current = { at: 0, failures: 0 }
        if (bounds.end > current) {
          // REST can see the new clock before SSE. Only publish once SSE confirms this minute.
          pending = { data, time: bounds.end, waitedAt: current }
        } else if (bounds.day === scope.day) {
          attemptedMinute = bounds.end
          setResult({ scope, data })
        }
      } catch (error) {
        if (controller.signal.aborted || !Number.isFinite(readMinute(scope))) return
        const wait = requestRetryWait(error)
        const retrying = wait !== null && retriedMinute !== requested
        if (wait !== null) {
          const failures = retry.current.failures + 1
          retry.current = { failures, at: Date.now() + Math.max(wait, Math.min(60_000, 1000 * 2 ** Math.min(failures, 6))) }
        }
        if (retrying) {
          retriedMinute = requested
          attemptedMinute = undefined
        }
        setResult((previous) => ({ scope, error, retrying, data: previous?.scope === scope ? previous.data : undefined }))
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
  }, [scope])

  useEffect(() => { wake.current?.() }, [minute])

  const current = result?.scope === scope ? result : undefined
  const data = current?.data
  return {
    data,
    error: current?.error,
    retrying: current?.retrying,
    stale: Boolean(data && Date.parse(data.simulated_at) !== minute),
  }
}
