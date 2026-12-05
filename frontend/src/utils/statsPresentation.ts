import type { LineDelayNow, Today } from '../types/stats.ts'
import type { Route } from '../types/network.ts'
import { normalizeRouteColor } from './routeColor.ts'
import { commercialLineKey } from './trainFilters.ts'

export const statsOperators = ['renfe', 'fgc'] as const
export type LinesSort = 'avg_delay_s' | 'max_delay_s' | 'trains'
const textOrder = new Intl.Collator('ca', { numeric: true })
const countFormat = new Intl.NumberFormat('ca-ES', { useGrouping: 'always' })
const percentFormat = new Intl.NumberFormat('ca-ES', { style: 'percent', maximumFractionDigits: 1 })
const delayFormat = new Intl.NumberFormat('ca-ES', { maximumFractionDigits: 1 })
const shortDelayFormat = new Intl.NumberFormat('ca-ES', { maximumSignificantDigits: 2 })

export function formatStatsCount(value: number, estimated = false) {
  return `${estimated ? '≈ ' : ''}${countFormat.format(value)}`
}

export function delayedShare({ trains_now, over_15_min_now }: Today) {
  if (over_15_min_now > trains_now) return { inconsistent: true, percent: null, fraction: null, remaining: null }
  const fraction = trains_now ? over_15_min_now / trains_now : null
  return {
    inconsistent: false,
    percent: fraction === null ? null : percentFormat.format(fraction),
    fraction,
    remaining: trains_now - over_15_min_now,
  }
}

export function formatRankedDelay(seconds: number) {
  const minutes = seconds / 60
  const format = Math.abs(minutes) < 0.05 ? shortDelayFormat : delayFormat
  return `${format.format(minutes)} min`
}

function compareText(a: string, b: string) {
  return textOrder.compare(a, b) || (a < b ? -1 : Number(a > b))
}

export function rankedLines(lines: readonly LineDelayNow[], operator: string, order: LinesSort) {
  return lines.filter((row) => !operator || row.operator === operator).sort((a, b) =>
    b[order] - a[order] || compareText(a.operator, b.operator) || compareText(a.line, b.line))
}

export function lineCatalogInfo(routes: readonly Route[], { operator, line }: LineDelayNow) {
  const key = commercialLineKey(operator, line)
  const matches = key ? routes.filter((route) => commercialLineKey(route.operator, route.short_name) === key) : []
  const colors = new Set(matches.flatMap((route) => normalizeRouteColor(route.color)?.toLowerCase() ?? []))
  const chartOperator = statsOperators.find((value) => value === operator)
  return {
    color: colors.size === 1 ? [...colors][0] : null,
    evolution: key && chartOperator && line === line.trim() && matches.some((route) => route.operator === chartOperator)
      ? { operator: chartOperator, lineKey: key } : null,
  }
}
