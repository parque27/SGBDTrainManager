import type { TripDelay, TripStop } from '../types/history'

const minute = 60_000

export function tripDelayPoints(delays: readonly TripDelay[]) {
  const observations = delays.map(({ time, delay_s }) => ({
    time: Date.parse(time),
    minutes: delay_s !== null && Number.isFinite(delay_s) ? delay_s / 60 : null,
  })).filter(({ time }) => Number.isFinite(time)).sort((left, right) => left.time - right.time)

  return observations.flatMap((point, index) => {
    const previous = observations[index - 1]
    // The historic feed reports once per minute. A missing minute breaks the line.
    return previous && point.time - previous.time > minute
      ? [{ time: previous.time + minute, minutes: null }, point] : [point]
  })
}

export function tripStopStatus({ observed_arrival, skipped }: Pick<TripStop, 'observed_arrival' | 'skipped'>) {
  if (skipped) return 'Pas sense aturada o parada no observada'
  return observed_arrival ? null : 'Sense arribada observada'
}
