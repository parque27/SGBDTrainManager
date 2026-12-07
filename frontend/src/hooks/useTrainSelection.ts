import { useCallback, useMemo, useState } from 'react'
import { getTrain, getTrainTrail, trainRequestError } from '../api/trains'
import { emptyTrail, isVerifiedTrail, trailForMarker, verifiedTrailHistory } from '../components/map/trailGeoJson'
import type { TrailResponse, TrainCoordinates } from '../components/map/trailGeoJson'
import { hasTrainPosition } from '../components/map/trainGeoJson'
import type { TrainPresentation } from '../components/map/trainGeoJson'
import type { LivePositions } from '../types/live'
import { hasAnotherTrip, matchesTrain, observeTrain, retainedTrainObservation, selectedFeature, trainDetailsForMinute, trainSnapshotKey } from '../utils/trainIdentity'
import type { ObservedTrain, TrainIdentity } from '../utils/trainIdentity'
import { reliabilityTrainNumber } from '../utils/trainReliability'
import { useTrainResource } from './useTrainResource'

interface Selection extends TrainIdentity {
  cycle: number
}

interface TrainSelectionContext {
  positions: LivePositions | null
  presentation: TrainPresentation
  rendered: TrainPresentation | null
  visiblePositions: LivePositions['features']
  cycle: number
  trailStarts: ReadonlyMap<string, { since?: number }> | null
  connected: boolean
}

export type TrainAvailability = 'updating' | 'offline' | 'absent' | 'other-trip' | 'hidden' | 'no-position' | 'visible'

type Marker = TrainPresentation['trains']['features'][number]

function useSelectedTrail({ point, marker, since, journey, minute, markerMinute, requestKey, displayKey }: {
  point?: Marker
  marker?: Marker
  since?: number
  journey?: string
  minute?: string
  markerMinute?: string
  requestKey: string | null
  displayKey: string | null
}) {
  const trainId = point?.properties.train_id ?? null
  const coordinates = marker?.geometry.coordinates as TrainCoordinates | undefined
  const lon = point?.geometry.coordinates[0]
  const lat = point?.geometry.coordinates[1]
  const scope = useMemo(() => journey ? { journey } : undefined, [journey])
  const [verified, setVerified] = useState<{ scope: typeof scope; response?: TrailResponse }>({ scope })
  const loadTrail = useCallback(async (id: string, signal: AbortSignal) => {
    const data = await getTrainTrail(id, signal)
    return minute && lon !== undefined && lat !== undefined
      ? { data, minute, position: [lon, lat] as TrainCoordinates } : null
  }, [minute, lon, lat])
  const trail = useTrainResource(loadTrail, trainId, requestKey, {
    displayKey, scope,
  })
  const color = marker?.properties.color
  const response = trail?.data
  const previous = verified.scope === scope ? verified.response : undefined
  const valid = useMemo(() => Boolean(scope && response && trainId && isVerifiedTrail(response, trainId, since)),
    [scope, response, trainId, since])
  const knownTrip = Boolean(point?.properties.trip_id)
  const received = knownTrip && valid && response && markerMinute && Date.parse(response.minute) <= Date.parse(markerMinute)
    ? response : previous
  if (verified.scope !== scope || received !== previous) setVerified({ scope, response: received })

  const { current, history } = useMemo(() => {
    if (!scope || !coordinates || !trainId || !markerMinute) return { current: emptyTrail, history: emptyTrail }
    const newest = valid && response && (knownTrip || Date.parse(response.minute) === Date.parse(markerMinute))
      ? trailForMarker(response, trainId, markerMinute, coordinates, color, since) : emptyTrail
    const compatible = !newest.features.length && received && received !== response
      ? trailForMarker(received, trainId, markerMinute, coordinates, color, since) : newest
    return {
      current: compatible,
      history: !compatible.features.length && received
        ? verifiedTrailHistory(received, trainId, markerMinute, color, since) : emptyTrail,
    }
  }, [scope, coordinates, trainId, markerMinute, valid, response, color, since, received, knownTrip])

  return {
    trailGeoJson: current.features.length ? current : history,
    trailIsHistory: history.features.length > 0,
    trailError: scope && trail?.error ? trainRequestError(trail.error) : null,
    trailPending: Boolean(scope && markerMinute && (!valid || !response || Date.parse(response.minute) < Date.parse(markerMinute))),
  }
}

export default function useTrainSelection({
  positions, presentation, rendered, visiblePositions, cycle, trailStarts, connected,
}: TrainSelectionContext) {
  const [selection, setSelection] = useState<Selection | null>(null)
  const [observation, setObservation] = useState<ObservedTrain | null>(null)
  const [following, setFollowing] = useState(false)
  const [showTrail, setShowTrail] = useState(false)
  const [centerRequest, setCenterRequest] = useState<{ trainId: string; epoch: number } | null>(null)

  const { snapshot, epoch, trains } = presentation
  const feature = connected ? selectedFeature(selection, cycle, snapshot) : undefined
  const snapshotTrain = feature?.properties
  const visible = feature && visiblePositions.includes(feature)
  const point = visible ? trains.features.find(({ properties }) => matchesTrain(feature.properties, properties)) : undefined
  const marker = point && rendered?.trains.features.find(({ properties }) =>
    properties.train_id === point.properties.train_id && properties.trip_id === point.properties.trip_id)
  const coordinates = marker?.geometry.coordinates as TrainCoordinates | undefined
  const displayKey = snapshotTrain && snapshot ? trainSnapshotKey(snapshotTrain, snapshot, cycle, epoch) : null
  const requestKey = positions && positions === snapshot ? displayKey : null

  let availability: TrainAvailability
  if (!connected) availability = 'offline'
  else if (!snapshot) availability = 'updating'
  else if (!feature) availability = hasAnotherTrip(selection?.cycle === cycle ? selection : null, snapshot) ? 'other-trip' : 'absent'
  else if (!visible) availability = 'hidden'
  else if (!point) availability = 'no-position'
  else availability = 'visible'

  const commercialNumber = snapshotTrain ? reliabilityTrainNumber(snapshotTrain.operator, snapshotTrain.train_number) : null
  const trainId = snapshotTrain?.train_id ?? null
  const detail = useTrainResource(getTrain, trainId, requestKey, { displayKey })
  const train = snapshotTrain && snapshot ? trainDetailsForMinute(snapshotTrain, snapshot.simulated_at, detail?.data) : null
  const confirmed = train?.trip_id && train.time ? observeTrain(train, train.time, cycle, epoch) : null
  const known = retainedTrainObservation(observation, selection, cycle, epoch)
  if (selection && confirmed) {
    if (selection.trip_id == null) {
      setSelection({ ...selection, trip_id: confirmed.trip_id })
    }
    if (!known || known.time !== confirmed.time || known.operator !== confirmed.operator || known.line !== confirmed.line
      || known.color !== confirmed.color || known.train_number !== confirmed.train_number || known.headsign !== confirmed.headsign) {
      setObservation(confirmed)
    }
  } else if (observation && !known) {
    setObservation(null)
  }
  if (following && availability !== 'visible' && availability !== 'updating') setFollowing(false)
  if (showTrail && (availability === 'absent' || availability === 'other-trip')) setShowTrail(false)

  const since = trainId ? trailStarts?.get(trainId)?.since : undefined
  const trailEnabled = Boolean(showTrail && point)
  const journey = trailEnabled ? JSON.stringify([epoch, cycle, trainId, snapshotTrain?.trip_id, since]) : undefined
  const trail = useSelectedTrail({
    point, marker, since, journey, minute: snapshot?.simulated_at, markerMinute: marker ? rendered?.snapshot?.simulated_at : undefined,
    requestKey: trailEnabled ? requestKey : null, displayKey: trailEnabled ? displayKey : null,
  })

  function selectTrain(identity: TrainIdentity, center: boolean, pendingMarker = false) {
    // Only the marker hit-test can select a train while REST is pending.
    const source = positions ?? (pendingMarker && connected ? rendered?.snapshot : null)
    const candidate = source?.features.find(({ properties }) => matchesTrain(identity, properties))
    if (!candidate) return false
    const { train_id, trip_id } = candidate.properties
    if (!selection || selection.cycle !== cycle || selection.train_id !== train_id
      || (selection.trip_id ?? null) !== (trip_id ?? null)) {
      setSelection({ train_id, trip_id, cycle })
      setObservation(null)
      setFollowing(false)
      setShowTrail(false)
      setCenterRequest(null)
    }
    if (center && trains.features.some(({ properties }) => matchesTrain(candidate.properties, properties))) {
      setCenterRequest({ trainId: train_id, epoch })
    }
    return true
  }

  function centerTrain() {
    if (coordinates && selection) setCenterRequest({ trainId: selection.train_id, epoch })
  }

  const canReveal = availability === 'hidden' && feature && hasTrainPosition(feature.geometry)
  function centerUnfilteredTrain() {
    if (canReveal) setCenterRequest({ trainId: feature.properties.train_id, epoch })
  }

  function stopFollowing() {
    setFollowing(false)
    setCenterRequest(null)
  }

  function clearSelection() {
    setSelection(null)
    setObservation(null)
    setFollowing(false)
    setShowTrail(false)
    setCenterRequest(null)
  }

  return {
    selection, train, lastObservation: known, commercialNumber, availability, following, showTrail, coordinates, ...trail,
    centerRequest: centerRequest?.epoch === epoch ? centerRequest : null,
    markerIdentity: marker?.properties ?? null, canReveal,
    detailError: detail?.error ? trainRequestError(detail.error) : null,
    trailHasLine: trail.trailGeoJson.features.length > 0,
    selectTrain, setFollowing, setShowTrail, centerTrain, centerUnfilteredTrain, stopFollowing, clearSelection,
  }
}
