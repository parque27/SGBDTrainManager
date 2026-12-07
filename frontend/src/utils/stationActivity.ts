import { simulatedDay } from './delaySeries.ts'

interface ActivitySnapshot<T> {
  value: T
  minute: number
}

export interface ActivitySnapshots<T> {
  latest?: ActivitySnapshot<T>
  previous?: ActivitySnapshot<T>
}

export function acceptStationActivity<T extends { at: string | null }>(
  current: ActivitySnapshots<T>, value: T, requested: number, minute: number,
): ActivitySnapshots<T> {
  const timestamp = value.at === null ? requested : Date.parse(value.at)
  if (!Number.isFinite(timestamp) || timestamp < requested || timestamp < (current.latest?.minute ?? -Infinity)) return current
  return {
    latest: { value, minute: timestamp },
    previous: current.latest && current.latest.minute <= minute ? current.latest : current.previous,
  }
}

export function presentStationActivity<T>(current: ActivitySnapshots<T>, minute: number | null) {
  if (minute === null) return undefined
  const candidate = current.latest && current.latest.minute <= minute ? current.latest : current.previous
  return candidate && candidate.minute <= minute && simulatedDay(candidate.minute) === simulatedDay(minute)
    ? candidate.value : undefined
}
