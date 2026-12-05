import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { requestRetryWait } from '../api/http'
import { networkRequestError } from '../api/network'
import { searchTrains } from '../api/trains'
import { toTrainGeoJson } from '../components/map/trainGeoJson'
import type { LivePositions } from '../types/live'
import { matchesTrain } from '../utils/trainIdentity'
import type { TrainIdentity } from '../utils/trainIdentity'

type Lookup =
  | { status: 'searching'; scope: string }
  | { status: 'checking'; scope: string; identity: TrainIdentity; at: string | null }
  | { status: 'error'; scope: string; message: string }

let retryAt = 0

export function useStationTrainLocation(
  scope: string, connected: boolean, positions: LivePositions | null, onSelect: (train: TrainIdentity) => void,
) {
  const request = useRef<AbortController | null>(null)
  const [lookup, setLookup] = useState<Lookup>()
  const current = connected && lookup?.scope === scope ? lookup : undefined
  const select = useEffectEvent(onSelect)

  if (!connected && lookup) setLookup(undefined)

  useLayoutEffect(() => () => request.current?.abort(), [scope, connected])

  useEffect(() => {
    if (current?.status !== 'checking') return
    const { identity, at } = current
    if (!positions || (at && Date.parse(at) > Date.parse(positions.simulated_at))) {
      const timer = window.setTimeout(setLookup, 10_000, {
        status: 'error', scope, message: 'No s’ha pogut confirmar el tren amb les posicions del minut actual.',
      })
      return () => window.clearTimeout(timer)
    }
    const feature = positions.features.find(({ properties }) => matchesTrain(identity, properties))
    if (feature && toTrainGeoJson([feature]).features.length) {
      select(feature.properties)
    } else {
      const message = feature ? 'El tren circula, però no té una posició disponible.'
        : 'Aquest viatge no circula al minut simulat actual.'
      const timer = window.setTimeout(setLookup, 0, { status: 'error', scope, message })
      return () => window.clearTimeout(timer)
    }
  }, [current, positions, scope])

  async function locateTrip(tripId: string) {
    request.current?.abort()
    if (retryAt > Date.now()) {
      setLookup({ status: 'error', scope, message: `Torna a provar la localització d’aquí a ${Math.ceil((retryAt - Date.now()) / 1000)} s.` })
      return
    }
    const controller = new AbortController()
    request.current = controller
    setLookup({ status: 'searching', scope })
    try {
      const result = await searchTrains({ trip_id: tripId }, controller.signal)
      if (controller.signal.aborted) return
      const matches = result.trains.filter((train) => train.trip_id === tripId)
      if (matches.length === 1) {
        setLookup({ status: 'checking', scope, identity: matches[0], at: result.simulated_at })
      } else {
        const message = matches.length > 1 ? 'La cerca ha retornat més d’un tren per al mateix viatge.'
          : 'El tren encara no circula o ja ha acabat el viatge.'
        setLookup({ status: 'error', scope, message })
      }
    } catch (error) {
      if (controller.signal.aborted) return
      const wait = requestRetryWait(error)
      if (wait != null) retryAt = Date.now() + wait
      setLookup({ status: 'error', scope, message: networkRequestError(error) })
    }
  }

  return {
    message: current?.status === 'error' ? current.message : undefined,
    pending: current?.status === 'searching' || current?.status === 'checking',
    locateTrip,
    locateTrain: (train: TrainIdentity) => setLookup({ status: 'checking', scope, identity: train, at: null }),
  }
}
