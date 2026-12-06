import type { LivePositions, LiveTrain, LiveTrainDetail } from '../types/live'

export type TrainIdentity = Pick<LiveTrain, 'train_id' | 'trip_id'>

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

export function trainSnapshotKey(train: LiveTrain, snapshot: LivePositions, cycle: number, epoch: number) {
  return JSON.stringify([cycle, epoch, snapshot.snapshot_id, snapshot.simulated_at, train.train_id, train.trip_id])
}

export function trainDetailsForMinute(train: LiveTrain, minute: string, detail?: LiveTrainDetail): LiveTrainDetail {
  const verified = detail && matchesKnownTrip(train, detail) && sameTrainMinute(detail.time, minute)
  return { ...(verified ? detail : undefined), ...train, time: minute }
}
