import { useMemo, useState } from 'react'
import { getTrain, getTrainTrail, trainRequestError } from '../api/trains'
import { emptyTrail, toTrailGeoJson } from '../components/map/trailGeoJson'
import type { TrainCoordinates } from '../components/map/trailGeoJson'
import type { TrainGeoJson } from '../components/map/trainGeoJson'
import type { LivePositions } from '../types/live'
import { matchesTrain, sameTrainMinute } from '../utils/trainIdentity'
import type { TrainIdentity } from '../utils/trainIdentity'
import { reliabilityTrainNumber } from '../utils/trainReliability'
import { useTrainResource } from './useTrainResource'

interface Selection extends TrainIdentity {
  cycle: number
  commercialNumber: string | null
}

interface TrainSelectionContext {
  positions: LivePositions | null
  visiblePositions: LivePositions['features']
  trains: TrainGeoJson
  cycle: number
  trailStarts: ReadonlyMap<string, { since?: number }> | null
  connected: boolean
}

export type TrainAvailability = 'updating' | 'offline' | 'absent' | 'hidden' | 'no-position' | 'visible'

export default function useTrainSelection({
  positions, visiblePositions, trains, cycle, trailStarts, connected,
}: TrainSelectionContext) {
  const [selection, setSelection] = useState<Selection | null>(null)
  const [following, setFollowing] = useState(false)
  const [showTrail, setShowTrail] = useState(false)
  const [centerRequest, setCenterRequest] = useState<{ trainId: string } | null>(null)

  const current = selection?.cycle === cycle
    ? positions?.features.find(({ properties }) => matchesTrain(selection, properties))
    : undefined
  const snapshotTrain = current?.properties
  const visible = current && visiblePositions.includes(current)
  const marker = visible ? trains.features.find(({ properties }) => properties.train_id === selection?.train_id) : undefined
  const coordinates = marker?.geometry.coordinates as TrainCoordinates | undefined
  const simulatedAt = positions?.simulated_at
  const key = snapshotTrain && positions
    ? JSON.stringify([cycle, positions.snapshot_id, snapshotTrain.train_id, snapshotTrain.trip_id])
    : null

  let availability: TrainAvailability
  if (!connected) availability = 'offline'
  else if (!positions) availability = 'updating'
  else if (!current) availability = 'absent'
  else if (!visible) availability = 'hidden'
  else if (!coordinates) availability = 'no-position'
  else availability = 'visible'

  const commercialNumber = snapshotTrain
    ? reliabilityTrainNumber(snapshotTrain.operator, snapshotTrain.train_number) : selection?.commercialNumber ?? null

  // Keep the selected journey and its commercial number between snapshots.
  if (selection && snapshotTrain) {
    const knownTrip = selection.trip_id == null && snapshotTrain.trip_id != null ? snapshotTrain.trip_id : undefined
    if (knownTrip !== undefined || selection.commercialNumber !== commercialNumber) {
      setSelection({ ...selection, trip_id: knownTrip ?? selection.trip_id, commercialNumber })
    }
  }
  if (following && availability !== 'visible' && availability !== 'updating') setFollowing(false)
  if (showTrail && availability === 'absent') setShowTrail(false)

  const trainId = snapshotTrain?.train_id ?? null
  const detail = useTrainResource(getTrain, trainId, key)
  const trail = useTrainResource(getTrainTrail, trainId, showTrail && coordinates ? key : null)
  const detailData = detail?.data
  const trailData = trail?.data
  const color = snapshotTrain?.color
  // Prefer snapshot fields, including explicit nulls and zero values that Redis hashes may omit.
  const confirmedDetail = detailData && snapshotTrain && matchesTrain(snapshotTrain, detailData)
    && sameTrainMinute(detailData.time, simulatedAt) ? detailData : undefined
  const train = snapshotTrain ? { ...confirmedDetail, ...snapshotTrain, time: confirmedDetail?.time ?? simulatedAt } : null
  const since = trainId ? trailStarts?.get(trainId)?.since : undefined
  const trailGeoJson = useMemo(() => (
    showTrail && trailData && trainId && simulatedAt && coordinates
      ? toTrailGeoJson(trailData, trainId, simulatedAt, coordinates, color, since)
      : emptyTrail
  ), [showTrail, trailData, trainId, simulatedAt, coordinates, color, since])

  function selectTrain(identity: TrainIdentity, center: boolean, pendingMarker = false) {
    const feature = positions?.features.find(({ properties }) => matchesTrain(identity, properties))
    if (!feature && !(pendingMarker && connected && !positions)) return false
    const { train_id, trip_id } = feature?.properties ?? identity
    const commercialNumber = reliabilityTrainNumber(feature?.properties.operator, feature?.properties.train_number)
    if (!selection || selection.cycle !== cycle || selection.train_id !== train_id
      || (selection.trip_id ?? null) !== (trip_id ?? null)) {
      setSelection({ train_id, trip_id, cycle, commercialNumber })
      setFollowing(false)
      setShowTrail(false)
      setCenterRequest(null)
    }
    if (center && feature && trains.features.some(({ properties }) => matchesTrain(feature.properties, properties))) {
      setCenterRequest({ trainId: train_id })
    }
    return true
  }

  function centerTrain() {
    if (coordinates && selection) setCenterRequest({ trainId: selection.train_id })
  }

  function centerUnfilteredTrain() {
    if (current) setCenterRequest({ trainId: current.properties.train_id })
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
    selection, train, commercialNumber, availability, following, showTrail, coordinates, centerRequest, trailGeoJson,
    detailError: detail?.error ? trainRequestError(detail.error) : null,
    trailError: showTrail && coordinates && trail?.error ? trainRequestError(trail.error) : null,
    trailPending: Boolean(showTrail && coordinates && !trail?.data && !trail?.error),
    trailHasLine: trailGeoJson.features.length > 0,
    selectTrain, setFollowing, setShowTrail, centerTrain, centerUnfilteredTrain, stopFollowing, clearSelection,
  }
}
