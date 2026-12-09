import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { requestRetryWait } from '../api/http'
import { simulatedDay } from '../utils/delaySeries'
import { statsMinute, statsSnapshotRelation } from '../utils/statsSnapshot'

interface Snapshot {
  simulated_at: string
}

interface SnapshotResult<T> {
  scope: object
  data?: T
  error?: unknown
  retrying?: boolean
  waitingForClock?: boolean
  behind?: boolean
}

export function useStatsSnapshot<T extends Snapshot>(
  active: boolean, simulatedAt: string | null, epoch: number,
  load: (signal: AbortSignal) => Promise<T>, validate: (data: T) => boolean, suspended = false,
) {
  const minute = statsMinute(simulatedAt)
  const day = active ? simulatedDay(minute) : null
  const scope = useMemo(() => ({ day, epoch }), [day, epoch])
  const [result, setResult] = useState<SnapshotResult<T>>()
  const wake = useRef<(() => void) | null>(null)
  const retryAt = useRef(0)
  const readMinute = useEffectEvent((requestScope: typeof scope) => requestScope === scope ? minute : NaN)

  const isSuspended = useEffectEvent(() => suspended)

  useEffect(() => {
    if (!scope.day) return
    const day = scope.day
    const controller = new AbortController()
    const { signal } = controller
    let timer: number | undefined
    let inFlight = false
    let attemptedMinute: number | undefined
    let retriedMinute: number | undefined
    let pending: { data: T; timestamp: number } | undefined
    let retryBehindAt = 0

    function report(status: Omit<SnapshotResult<T>, 'scope' | 'data'>) {
      setResult((previous) => ({ scope, data: previous?.scope === scope ? previous.data : undefined, ...status }))
    }

    function schedule() {
      const current = readMinute(scope)
      if (isSuspended() || signal.aborted || !Number.isFinite(current)) return
      if (pending) {
        if (pending.timestamp > current) return
        if (pending.timestamp === current) {
          attemptedMinute = current
          setResult({ scope, data: pending.data })
        }
        pending = undefined
      }
      if (inFlight || timer !== undefined || attemptedMinute === current) return
      timer = window.setTimeout(() => {
        timer = undefined
        void refresh()
      }, Math.max(0, Math.max(retryAt.current, retryBehindAt) - Date.now()))
    }

    async function refresh() {
      const requested = readMinute(scope)
      if (isSuspended() || signal.aborted || !Number.isFinite(requested) || requested === attemptedMinute) return
      attemptedMinute = requested
      inFlight = true
      try {
        const data = await load(signal)
        const current = readMinute(scope)
        if (signal.aborted || !Number.isFinite(current)) return
        const timestamp = statsMinute(data?.simulated_at)
        const relation = statsSnapshotRelation(timestamp, current, day)
        if (relation === 'invalid' || !validate(data)) throw new Error('Resposta estadística no vàlida.')
        retryAt.current = 0
        if (relation === 'current') {
          attemptedMinute = current
          setResult({ scope, data })
        } else if (relation === 'ahead' || relation === 'other-day') {
          attemptedMinute = current
          if (relation === 'ahead') pending = { data, timestamp }
          report({ waitingForClock: true })
        } else if (requested === current) {
          if (retriedMinute !== current) {
            retriedMinute = current
            attemptedMinute = undefined
            retryBehindAt = Date.now() + 1000
            report({ behind: true })
          } else {
            report({ behind: true })
          }
        }
      } catch (error) {
        if (signal.aborted || !Number.isFinite(readMinute(scope))) return
        const wait = requestRetryWait(error)
        const retrying = wait !== null && retriedMinute !== requested
        if (wait !== null) retryAt.current = Date.now() + Math.max(1000, wait)
        if (retrying) {
          retriedMinute = requested
          attemptedMinute = undefined
        }
        report({ error, retrying })
      } finally {
        inFlight = false
        schedule()
      }
    }

    wake.current = schedule
    if (retryAt.current > Date.now()) report({ retrying: true })
    schedule()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      wake.current = null
    }
  }, [scope, load, validate])

  useEffect(() => { wake.current?.() }, [minute, suspended])

  const current = result?.scope === scope ? result : undefined
  return {
    data: current?.data,
    error: current?.error,
    retrying: current?.retrying,
    waitingForClock: current?.waitingForClock,
    behind: current?.behind,
    stale: Boolean(current?.data && statsMinute(current.data.simulated_at) !== minute),
  }
}
