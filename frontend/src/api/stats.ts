import { getJson } from './http'
import type { DelaySeries, LinesNow, Today } from '../types/stats'
import type { delayRequest } from '../utils/delayQuery'

export function getDelaySeries(request: ReturnType<typeof delayRequest>, signal?: AbortSignal) {
  return getJson<DelaySeries>(request.path, signal)
}

export function getStatsToday(signal: AbortSignal) {
  return getJson<Today>('/stats/today', signal)
}

export function getStatsLines(signal: AbortSignal) {
  return getJson<LinesNow>('/stats/lines', signal)
}
