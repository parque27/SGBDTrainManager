import type { ActiveIncidents, Incident, KnownIncidentType } from '../types/events'
import type { LiveTrain } from '../types/live'
import type { Route, StationFeature } from '../types/network'
import { normalizeRouteColor } from './routeColor.ts'
import { formatDelay } from './trainPresentation.ts'

export const incidentTypes = {
  cancellation: { label: 'Cancel·lació', filter: 'Cancel·lacions' },
  alert: { label: 'Avís de servei', filter: 'Avisos de servei' },
  unexpected_stop: { label: 'Aturada inesperada', filter: 'Aturades inesperades' },
} satisfies Record<KnownIncidentType, { label: string; filter: string }>

export type IncidentFilter = KnownIncidentType | 'all'

export function incidentTypeLabel(type: string) {
  return Object.hasOwn(incidentTypes, type) ? incidentTypes[type as KnownIncidentType].label : 'Incidència'
}

export function formatDetectedDelay(delay: number | null) {
  return delay === null ? 'Retard no disponible' : formatDelay(delay)
}

export function summarizeIncidents(data: ActiveIncidents, filter: IncidentFilter) {
  const incidents = filter === 'all' ? data.incidents : data.incidents.filter(({ type }) => type === filter)
  return { incidents, total: data.count, matching: incidents.length }
}

export function findIncidentTrain<T extends Pick<LiveTrain, 'train_id' | 'trip_id'>>(
  { train_id, trip_id }: Pick<Incident, 'train_id' | 'trip_id'>,
  trains: readonly T[],
) {
  if (!train_id && !trip_id) return undefined
  const matches = trains.filter((train) => (!train_id || train.train_id === train_id)
    && (!trip_id || train.trip_id === trip_id))
  return matches.length === 1 ? matches[0] : undefined
}

export function findIncidentStation(
  { station_id }: Pick<Incident, 'station_id'>, stations: ReadonlyMap<string, StationFeature>,
) {
  return station_id ? stations.get(station_id) : undefined
}

export function incidentLine(
  { route_id, operator, line }: Pick<Incident, 'route_id' | 'operator' | 'line'>,
  routes: readonly Route[],
) {
  const route = route_id ? routes.find((candidate) => candidate.route_id === route_id) : undefined
  const name = line || route?.short_name || route?.long_name || route_id
  const colors = new Set(routes.filter((candidate) => operator && line
    && candidate.operator === operator && candidate.short_name === line)
    .map(({ color }) => normalizeRouteColor(color)).filter(Boolean))
  const color = normalizeRouteColor(route?.color) ?? (colors.size === 1 ? [...colors][0] : null)
  return { name, color }
}
