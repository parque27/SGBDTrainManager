import { getJson } from './http'
import type { DelaySeries } from '../types/stats'
import type { delayRequest } from '../utils/delayQuery'

export function getDelaySeries(request: ReturnType<typeof delayRequest>, signal?: AbortSignal) {
  return getJson<DelaySeries>(request.path, signal)
}
