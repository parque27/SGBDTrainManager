import { useLayoutEffect, useRef, useState } from 'react'
import { getTracks } from '../api/network'
import type { TrackTolerance, TrackViewport } from '../utils/trackBounds'
import { trackBoundsContain, trackBoundsOverlap, trackCoverageContains } from '../utils/trackBounds'
import type { TrackCoverage } from '../utils/trackRequest'
import { scheduleTrackRequest } from '../utils/trackRequest'

export function useTrackLayer(viewport: (TrackViewport & { tolerance: TrackTolerance }) | null, enabled: boolean, moving: boolean) {
  const [loaded, setLoaded] = useState<TrackCoverage & { tolerance: TrackTolerance }>()
  const [error, setError] = useState<unknown>(null)
  const cooldown = useRef(0)
  const active = enabled && viewport !== null
  const covered = active && loaded !== undefined && trackCoverageContains(loaded, viewport.bbox, viewport.tolerance)
  const bbox = active && !moving && !covered ? viewport.expandedBbox : null
  const tolerance = viewport?.tolerance

  useLayoutEffect(() => {
    if (!bbox || !tolerance) return
    return scheduleTrackRequest((box, signal) => getTracks(box, signal, tolerance), bbox, cooldown, (coverage) => {
      setLoaded({ ...coverage, tolerance })
      setError(null)
    }, (failure) => setError(() => failure))
  }, [bbox, tolerance])

  // Keep the worker's last source data through pending requests, errors and visibility changes.
  return {
    data: loaded?.data,
    visible: active && loaded !== undefined && (moving || trackBoundsOverlap(loaded.bbox, viewport.bbox)),
    error: active && !covered ? error : null,
    pending: active && !covered,
    partial: active && (viewport.clipped || (loaded !== undefined && !trackBoundsContain(loaded.bbox, viewport.bbox))),
  }
}
