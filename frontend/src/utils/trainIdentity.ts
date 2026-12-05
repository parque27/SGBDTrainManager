import type { LiveTrain } from '../types/live'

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
