import { useCallback, useMemo, useState } from 'react'
import { getTrain, getTrainTrail, trainRequestError } from '../api/trains'
import { emptyTrail, trailForMarker } from '../components/map/trailGeoJson'
import type { TrainCoordinates } from '../components/map/trailGeoJson'
import { hasTrainPosition } from '../components/map/trainGeoJson'
import type { TrainPresentation } from '../components/map/trainGeoJson'
import type { LivePositions } from '../types/live'
import { matchesTrain, selectedFeature, trainDetailsForMinute, trainSnapshotKey } from '../utils/trainIdentity'
import type { TrainIdentity } from '../utils/trainIdentity'
import { reliabilityTrainNumber } from '../utils/trainReliability'
import { useTrainResource } from './useTrainResource'

interface Selection extends TrainIdentity {
  cycle: number
  commercialNumber: string | null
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

export type TrainAvailability = 'updating' | 'offline' | 'absent' | 'hidden' | 'no-position' | 'visible'

type Marker = TrainPresentation['trains']['features'][number]

function useSelectedTrail({ point, marker, since, scope, minute, markerMinute, requestKey, displayKey }: {
  point?: Marker
  marker?: Marker
  since?: number
  scope?: string
  minute?: string
  markerMinute?: string
  requestKey: string | null
  displayKey: string | null
}) {
  const trainId = point?.properties.train_id ?? null
  const coordinates = marker?.geometry.coordinates as TrainCoordinates | undefined
  const lon = point?.geometry.coordinates[0]
  const lat = point?.geometry.coordinates[1]
  const loadTrail = useCallback(async (id: string, signal: AbortSignal) => {
    const data = await getTrainTrail(id, signal)
    return minute && lon !== undefined && lat !== undefined
      ? { data, minute, position: [lon, lat] as TrainCoordinates } : null
  }, [minute, lon, lat])
  const trail = useTrainResource(loadTrail, trainId, requestKey, {
    displayKey, scope,
  })
  const color = marker?.properties.color
  const trailData = trail?.data
  const trailGeoJson = useMemo(() => (
    trailData && coordinates && trainId && markerMinute
      ? trailForMarker(trailData, trainId, markerMinute, coordinates, color, since)
      : emptyTrail
  ), [trailData, coordinates, trainId, markerMinute, color, since])

  return { trail, trailGeoJson }
}

export default function useTrainSelection({
  positions, presentation, rendered, visiblePositions, cycle, trailStarts, connected,
}: TrainSelectionContext) {
  const [selection, setSelection] = useState<Selection | null>(null)
  const [following, setFollowing] = useState(false)
  const [showTrail, setShowTrail] = useState(false)
  const [centerRequest, setCenterRequest] = useState<{ trainId: string; epoch: number } | null>(null)

  const { snapshot, epoch, trains } = presentation
  const feature = selectedFeature(selection, cycle, snapshot)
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
  else if (!feature) availability = 'absent'
  else if (!visible) availability = 'hidden'
  else if (!point) availability = 'no-position'
  else availability = 'visible'

  const commercialNumber = snapshotTrain
    ? reliabilityTrainNumber(snapshotTrain.operator, snapshotTrain.train_number) : selection?.cycle === cycle ? selection.commercialNumber : null
  if (selection && snapshotTrain) {
    const knownTrip = selection.trip_id == null && snapshotTrain.trip_id != null ? snapshotTrain.trip_id : undefined
    if (knownTrip !== undefined || selection.commercialNumber !== commercialNumber) {
      setSelection({ ...selection, trip_id: knownTrip ?? selection.trip_id, commercialNumber })
    }
  }
  if (following && availability !== 'visible' && availability !== 'updating') setFollowing(false)
  if (showTrail && availability === 'absent') setShowTrail(false)

  const trainId = snapshotTrain?.train_id ?? null
  const detail = useTrainResource(getTrain, trainId, requestKey, { displayKey })
  const train = snapshotTrain && snapshot
    ? trainDetailsForMinute(snapshotTrain, snapshot.simulated_at, detail?.data) : null

  const since = trainId ? trailStarts?.get(trainId)?.since : undefined
  const scope = snapshotTrain?.trip_id ? JSON.stringify([epoch, cycle, trainId, snapshotTrain.trip_id, since]) : undefined
  const trailEnabled = Boolean(showTrail && point)
  const { trail, trailGeoJson } = useSelectedTrail({
    point, marker, since, scope, minute: snapshot?.simulated_at, markerMinute: rendered?.snapshot?.simulated_at,
    requestKey: trailEnabled ? requestKey : null, displayKey: trailEnabled ? displayKey : null,
  })

  function selectTrain(identity: TrainIdentity, center: boolean, pendingMarker = false) {
    // Only the marker hit-test can select a train while REST is pending.
    const source = positions ?? (pendingMarker && connected ? rendered?.snapshot : null)
    const candidate = source?.features.find(({ properties }) => matchesTrain(identity, properties))
    if (!candidate) return false
    const { train_id, trip_id, operator, train_number } = candidate.properties
    if (!selection || selection.cycle !== cycle || selection.train_id !== train_id
      || (selection.trip_id ?? null) !== (trip_id ?? null)) {
      setSelection({ train_id, trip_id, cycle, commercialNumber: reliabilityTrainNumber(operator, train_number) })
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
    setFollowing(false)
    setShowTrail(false)
    setCenterRequest(null)
  }

  return {
    selection, train, commercialNumber, availability, following, showTrail, coordinates, trailGeoJson,
    centerRequest: centerRequest?.epoch === epoch ? centerRequest : null,
    markerIdentity: marker?.properties ?? null, canReveal,
    detailError: detail?.error ? trainRequestError(detail.error) : null,
    trailError: showTrail && coordinates && trail?.error ? trainRequestError(trail.error) : null,
    trailPending: Boolean(showTrail && coordinates && !trail?.data && !trail?.error),
    trailHasLine: trailGeoJson.features.length > 0,
    selectTrain, setFollowing, setShowTrail, centerTrain, centerUnfilteredTrain, stopFollowing, clearSelection,
  }
}
