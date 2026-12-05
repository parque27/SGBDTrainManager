import type { DelayFilters, DelaySeries, StatsOperator } from '../types/stats.ts'

export function lineDelayPath(operator: StatsOperator, line: string) {
  return `/stats/lines/${encodeURIComponent(operator)}/${encodeURIComponent(line)}/delay`
}

export function delayRequest(filters: DelayFilters, bucket: number) {
  const { service, operator, line } = filters
  const query = new URLSearchParams({ bucket_min: String(bucket) })
  const expected: Record<string, string> = {}
  if (service) expected.service = service
  if (operator) expected.operator = operator
  if (line) expected.line = line

  // FastAPI decodes escaped slashes before matching a path segment.
  const singleLine = !service && operator && line && !line.includes('/') && line !== '.' && line !== '..'
  if (!singleLine) for (const [key, value] of Object.entries(expected)) query.set(key, value)
  const endpoint = singleLine ? lineDelayPath(operator, line) : '/stats/delay'
  return { path: `${endpoint}?${query}`, filters: expected, bucket }
}

export function matchesDelayRequest(series: DelaySeries, request: ReturnType<typeof delayRequest>) {
  const filters = series.filters
  const expected = Object.entries(request.filters)
  return series.bucket_min === request.bucket && filters != null
    && Object.keys(filters).length === expected.length
    && expected.every(([key, value]) => filters[key] === value)
}
