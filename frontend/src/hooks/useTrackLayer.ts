import { useLayoutEffect, useRef, useState } from 'react'
import { getTracks } from '../api/network'
import type { TrackViewport } from '../utils/trackBounds'
import { trackBoundsContain, trackBoundsOverlap } from '../utils/trackBounds'
import type { TrackCoverage } from '../utils/trackRequest'
import { scheduleTrackRequest } from '../utils/trackRequest'

export function useTrackLayer(viewport: TrackViewport | null, enabled: boolean, moving: boolean) {
  const [loaded, setLoaded] = useState<TrackCoverage>()
  const [error, setError] = useState<unknown>(null)
  const cooldown = useRef(0)
  const active = enabled && viewport !== null
  const covered = active && loaded !== undefined && trackBoundsContain(loaded.bbox, viewport.bbox)
  const bbox = active && !moving && !covered ? viewport.expandedBbox : null

  useLayoutEffect(() => {
    if (!bbox) return
    return scheduleTrackRequest(getTracks, bbox, cooldown, (coverage) => {
      setLoaded(coverage)
      setError(null)
    }, (failure) => setError(() => failure))
  }, [bbox])

  // Keep the worker's last source data through pending requests, errors and visibility changes.
  return {
    data: loaded?.data,
    visible: active && loaded !== undefined && (moving || trackBoundsOverlap(loaded.bbox, viewport.bbox)),
    error: active && !covered ? error : null,
    pending: active && !covered,
    partial: active && (viewport.clipped || (!covered && loaded !== undefined)),
  }
}
