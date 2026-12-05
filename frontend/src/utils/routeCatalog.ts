import { services } from '../types/filters.ts'
import type { Service } from '../types/filters.ts'
import type { Route } from '../types/network.ts'
import { normalizeRouteColor } from './routeColor.ts'
import { commercialLineKey } from './trainFilters.ts'

export interface CommercialLine {
  key: string
  name: string
  operator: string
  color: string | null
  longNames: Set<string>
  showOperator: boolean
}

export interface LineGroup {
  service: Service | null
  lines: CommercialLine[]
}

export type RouteCatalog =
  | { status: 'loading' | 'error' }
  | { status: 'ready'; groups: LineGroup[]; routes: Route[] }

const lineOrder = new Intl.Collator('ca', { numeric: true })

export function groupCommercialLines(routes: readonly Route[]): LineGroup[] {
  const lines = new Map<string, CommercialLine & { service: Service | null }>()
  const nameCounts = new Map<string, number>()

  for (const route of routes) {
    const operator = route.operator?.trim()
    const name = route.short_name?.trim()
    const key = commercialLineKey(operator, name)
    if (!operator || !name || key === null) continue
    const color = normalizeRouteColor(route.color)
    const service = services.find((value) => value === route.service) ?? null
    const existing = lines.get(key)
    if (existing) {
      existing.color ??= color
      existing.service ??= service
      if (route.long_name) existing.longNames.add(route.long_name)
    } else {
      lines.set(key, {
        key, name, operator, service, color, showOperator: false,
        longNames: new Set(route.long_name ? [route.long_name] : []),
      })
      nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1)
    }
  }

  const groups = new Map<Service | null, LineGroup>(
    [...services, null].map((service) => [service, { service, lines: [] }]),
  )
  for (const line of lines.values()) {
    line.showOperator = (nameCounts.get(line.name) ?? 0) > 1
    groups.get(line.service)?.lines.push(line)
  }
  for (const group of groups.values()) {
    group.lines.sort((a, b) => lineOrder.compare(a.name, b.name) || lineOrder.compare(a.operator, b.operator))
  }
  return [...groups.values()].filter((group) => group.lines.length > 0)
}

export function normalizeLineSearch(value: string) {
  return value.trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('ca')
}

export function matchesLineSearch(line: CommercialLine, query: string) {
  return [line.name, ...line.longNames].some((name) => normalizeLineSearch(name).includes(query))
}
