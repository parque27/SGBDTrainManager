import { requestRetryWait } from '../api/http.ts'
import type { TrackGeoJson } from '../types/network'

export interface TrackCoverage {
  bbox: string
  data: TrackGeoJson
}

export function scheduleTrackRequest(
  load: (bbox: string, signal: AbortSignal) => Promise<TrackGeoJson>,
  bbox: string,
  cooldown: { current: number },
  onCoverage: (coverage: TrackCoverage) => void,
  onError: (error: unknown) => void,
  delay = 400,
) {
  const request = new AbortController()
  let timer = setTimeout(fetchTracks, Math.max(delay, cooldown.current - Date.now()))

  async function fetchTracks() {
    try {
      const data = await load(bbox, request.signal)
      if (request.signal.aborted) return
      if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
        throw new Error('Invalid railway track collection')
      }
      cooldown.current = 0
      onCoverage({ bbox, data })
    } catch (error) {
      if (request.signal.aborted) return
      const wait = requestRetryWait(error)
      if (wait !== null) {
        const retryDelay = Math.max(1000, wait)
        cooldown.current = Date.now() + retryDelay
        timer = setTimeout(fetchTracks, retryDelay)
      }
      onError(error)
    }
  }

  return () => {
    request.abort()
    clearTimeout(timer)
  }
}
