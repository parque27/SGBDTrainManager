import type { Map, MapMovementEvent } from 'maplibre-gl'
import type { TrainCoordinates } from './trailGeoJson'

const FOLLOW_DURATION_MS = 500
const followEvent = { trainFollow: true }

export function createTrainCamera(map: Pick<Map, 'on' | 'off' | 'stop' | 'isMoving' | 'isZooming' | 'getCenter' | 'jumpTo' | 'easeTo'>) {
  let easing = false

  function finish(event: MapMovementEvent) {
    if ('trainFollow' in event) easing = false
  }
  map.on('moveend', finish)

  function cancel() {
    if (!easing) return
    easing = false
    map.stop()
  }

  return {
    sync(center: TrainCoordinates, following: boolean, explicit: boolean) {
      if ((!explicit && !following) || map.isZooming()) return false
      if (!explicit && map.isMoving() && !easing) return false
      const current = map.getCenter()
      if (Math.abs(current.lng - center[0]) <= 1e-8 && Math.abs(current.lat - center[1]) <= 1e-8) {
        // A new sample can coincide with the current center while the old ease still has a different destination.
        cancel()
        return true
      }
      if (explicit) {
        cancel()
        map.jumpTo({ center })
      } else {
        // Reusing the ease ID replaces an in-flight transition from the camera's current position.
        // MapLibre applies prefers-reduced-motion to non-essential transitions.
        easing = true
        map.easeTo({ center, duration: FOLLOW_DURATION_MS, easeId: 'ocemt-train-follow' }, followEvent)
      }
      return true
    },
    cancel,
    dispose() {
      cancel()
      map.off('moveend', finish)
    },
  }
}
