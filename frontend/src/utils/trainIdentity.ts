import type { LivePositions, LiveTrain, LiveTrainDetail } from '../types/live'

export type TrainIdentity = Pick<LiveTrain, 'train_id' | 'trip_id'>

export type ObservedTrain = TrainIdentity & Pick<LiveTrain, 'operator' | 'line' | 'color' | 'train_number' | 'headsign'> & {
  cycle: number
  epoch: number
  time: string
}

export function observeTrain(train: LiveTrain, time: string, cycle: number, epoch: number): ObservedTrain {
  const { train_id, trip_id, operator, line, color, train_number, headsign } = train
  return { train_id, trip_id, operator, line, color, train_number, headsign, time, cycle, epoch }
}

export function retainedTrainObservation(
  observation: ObservedTrain | null, selection: TrainIdentity | null, cycle: number, epoch: number,
) {
  return observation && selection && observation.cycle === cycle && observation.epoch === epoch
    && matchesKnownTrip(selection, observation) ? observation : null
}

export function matchesTrain(identity: TrainIdentity, candidate: TrainIdentity) {
  return identity.train_id === candidate.train_id
    && (identity.trip_id == null || identity.trip_id === candidate.trip_id)
}

export function matchesKnownTrip(identity: TrainIdentity, candidate: TrainIdentity) {
  return Boolean(identity.trip_id && identity.trip_id === candidate.trip_id && identity.train_id === candidate.train_id)
}

export function sameTrainMinute(left?: string | null, right?: string | null) {
  return Boolean(left && right && Date.parse(left) === Date.parse(right))
}

export function trainTrailStarts(
  current: readonly LiveTrain[],
  previous: ReadonlyMap<string, { trip: string | null; since?: number }> | null,
  minute: number,
  jumped: boolean,
) {
  return new Map(current.map(({ train_id, trip_id }) => {
    const trip = trip_id ?? null
    const before = previous?.get(train_id)
    const since = jumped || (previous && before?.trip !== trip) ? minute : before?.since
    return [train_id, { trip, since }] as const
  }))
}

export function selectedFeature(selection: (TrainIdentity & { cycle: number }) | null, cycle: number, snapshot: LivePositions | null) {
  return selection?.cycle === cycle
    ? snapshot?.features.find(({ properties }) => matchesTrain(selection, properties))
    : undefined
}

export function hasAnotherTrip(selection: TrainIdentity | null, snapshot: LivePositions) {
  return Boolean(selection?.trip_id && snapshot.features.some(({ properties }) =>
    properties.train_id === selection.train_id && properties.trip_id && properties.trip_id !== selection.trip_id))
}

export function trainSnapshotKey(train: LiveTrain, snapshot: LivePositions, cycle: number, epoch: number) {
  return JSON.stringify([cycle, epoch, snapshot.snapshot_id, snapshot.simulated_at, train.train_id, train.trip_id])
}

export function trainDetailsForMinute(train: LiveTrain, minute: string, detail?: LiveTrainDetail): LiveTrainDetail {
  const verified = detail && matchesKnownTrip(train, detail) && sameTrainMinute(detail.time, minute)
  return { ...(verified ? detail : undefined), ...train, time: minute }
}
