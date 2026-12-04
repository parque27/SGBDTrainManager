import { getJson } from './http'
import type { Route } from '../types/network'

export function getRoutes(signal?: AbortSignal) {
  return getJson<Route[]>('/routes', signal)
}
