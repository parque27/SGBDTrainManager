import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { requestRetryWait } from '../api/http'
import { getDepartures } from '../api/network'
import { searchTrains } from '../api/trains'
import type { TrainSearch } from '../types/live'
import type { DepartureBoard, StationTab } from '../types/network'
import { sameTrainMinute } from '../utils/trainIdentity'

type StationActivity =
  | { tab: 'departures'; data: DepartureBoard; at: string }
  | { tab: 'approaching'; data: TrainSearch; at: string | null }

interface ActivityResult {
  scope: string
  value?: StationActivity
  error?: unknown
}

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

export function useStationActivity(stationId: string, tab: StationTab, cycle: number, minute: string | null) {
  const scope = JSON.stringify([stationId, tab, cycle])
  const enabled = minute !== null
  const [result, setResult] = useState<ActivityResult>()
  const wake = useRef<(() => void) | null>(null)
  const currentMinute = useEffectEvent((requestScope: string) => requestScope === scope ? minute : null)

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    let active = false
    let attemptedMinute: string | null = null
    let responseMinute: string | null = null
    let timer: number | undefined
    let nextAttempt = 0

    function schedule() {
      const current = currentMinute(scope)
      if (controller.signal.aborted || active || timer !== undefined || !current
        || current === attemptedMinute || sameTrainMinute(responseMinute, current)) return
      timer = window.setTimeout(() => {
        timer = undefined
        void refresh()
      }, Math.max(0, Math.max(retryAt[tab], nextAttempt) - Date.now()))
    }

    async function refresh() {
      const requested = currentMinute(scope)
      if (controller.signal.aborted || !requested) return
      active = true
      attemptedMinute = requested
      try {
        const value = await loadActivity(stationId, tab, controller.signal)
        if (!currentMinute(scope) || controller.signal.aborted) return
        if (value.at && Date.parse(value.at) < Date.parse(requested)) {
          // A response behind even the requested minute cannot confirm this view.
          attemptedMinute = null
          nextAttempt = Date.now() + 1000
          return
        }
        nextAttempt = 0
        responseMinute = value.at
        setResult({ scope, value })
      } catch (error) {
        if (!currentMinute(scope) || controller.signal.aborted) return
        const wait = requestRetryWait(error)
        if (wait != null) {
          retryAt[tab] = Date.now() + Math.max(1000, wait)
          attemptedMinute = null
        }
        setResult((previous) => ({ scope, error, value: previous?.scope === scope ? previous.value : undefined }))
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
  }, [enabled, scope, stationId, tab])

  useEffect(() => {
    wake.current?.()
  }, [minute])

  const current = result?.scope === scope ? result : undefined
  const future = Boolean(minute && current?.value?.at && Date.parse(current.value.at) > Date.parse(minute))
  const value = future ? undefined : current?.value
  return {
    value,
    error: current?.error,
    stale: Boolean(value && (current?.error || !sameTrainMinute(value.at, minute))),
  }
}
