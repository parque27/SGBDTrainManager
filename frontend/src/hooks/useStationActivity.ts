import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { requestRetryWait } from '../api/http'
import { getDepartures } from '../api/network'
import { searchTrains } from '../api/trains'
import type { TrainSearch } from '../types/live'
import type { DepartureBoard, StationTab } from '../types/network'
import { acceptStationActivity, presentStationActivity } from '../utils/stationActivity'
import type { ActivitySnapshots } from '../utils/stationActivity'
import { sameTrainMinute } from '../utils/trainIdentity'

type StationActivity =
  | { tab: 'departures'; data: DepartureBoard; at: string }
  | { tab: 'approaching'; data: TrainSearch; at: string | null }

// Backoff still applies after switching stations or reopening the panel.
const retryAt: Record<StationTab, number> = { departures: 0, approaching: 0 }

async function loadActivity(stationId: string, tab: StationTab, signal: AbortSignal): Promise<StationActivity> {
  if (tab === 'departures') {
    const data = await getDepartures(stationId, signal)
    if (data.mode !== 'live' || data.station_id !== stationId) throw new Error('Invalid departure board')
    return { tab, data, at: data.at }
  }
  const data = await searchTrains({ next_station: stationId, limit: 300 }, signal)
  return { tab, data, at: data.simulated_at }
}

export function useStationActivity(stationId: string, tab: StationTab, cycle: number, epoch: number, at: string | null) {
  const timestamp = at === null ? NaN : Date.parse(at)
  const minute = Number.isFinite(timestamp) ? timestamp : null
  const enabled = minute !== null
  const scope = useMemo(() => ({ stationId, tab, cycle, epoch, enabled }), [stationId, tab, cycle, epoch, enabled])
  const [result, setResult] = useState<ActivitySnapshots<StationActivity> & {
    scope: typeof scope; error?: unknown; retryAt?: number
  }>()
  const wake = useRef<(() => void) | null>(null)
  const currentMinute = useEffectEvent((requestScope: typeof scope) => requestScope === scope ? minute : null)

  useEffect(() => {
    if (!scope.enabled) return
    const controller = new AbortController()
    let active = false
    let attemptedMinute: number | null = null
    let receivedMinute: number | null = null
    let behindAt: number | null = null
    let timer: number | undefined
    let nextAttempt = 0

    function schedule() {
      const current = currentMinute(scope)
      if (controller.signal.aborted || active || timer !== undefined || current === null
        || current === attemptedMinute || (receivedMinute !== null && receivedMinute >= current)) return
      timer = window.setTimeout(() => {
        timer = undefined
        void refresh()
      }, Math.max(0, Math.max(retryAt[tab], nextAttempt) - Date.now()))
    }

    async function refresh() {
      const requested = currentMinute(scope)
      if (controller.signal.aborted || requested === null) return
      active = true
      attemptedMinute = requested
      try {
        const value = await loadActivity(stationId, tab, controller.signal)
        const current = currentMinute(scope)
        if (current === null || controller.signal.aborted) return
        const responseMinute = value.at === null ? requested : Date.parse(value.at)
        if (!Number.isFinite(responseMinute)) throw new Error('Invalid simulation time')
        if (responseMinute < requested) {
          if (behindAt === requested) throw new Error('Station activity snapshot behind the clock')
          behindAt = requested
          attemptedMinute = null
          nextAttempt = Date.now() + 1000
          return
        }
        nextAttempt = 0
        receivedMinute = responseMinute
        setResult((previous) => ({
          scope, ...acceptStationActivity(previous?.scope === scope ? previous : {}, value, requested, current),
          error: undefined, retryAt: undefined,
        }))
      } catch (error) {
        if (currentMinute(scope) === null || controller.signal.aborted) return
        const wait = requestRetryWait(error)
        if (wait != null) {
          retryAt[tab] = Date.now() + Math.max(1000, wait)
          attemptedMinute = null
        }
        setResult((previous) => ({
          ...(previous?.scope === scope ? previous : {}),
          scope, error, retryAt: wait === null ? undefined : retryAt[tab],
        }))
      } finally {
        active = false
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
  }, [scope, stationId, tab])

  useEffect(() => {
    wake.current?.()
  }, [minute])

  const current = scope.enabled && result?.scope === scope ? result : undefined
  const value = presentStationActivity(current ?? {}, minute)
  return {
    value,
    error: current?.error,
    retryAt: current?.retryAt,
    stale: Boolean(value && (current?.error || !sameTrainMinute(value.at, at))),
  }
}
