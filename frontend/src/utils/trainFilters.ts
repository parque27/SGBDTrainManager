import type { Selection, TrainFilters } from '../types/filters'
import type { LivePositions } from '../types/live'

export function commercialLineKey(operator?: string | null, line?: string | null) {
  const operatorName = operator?.trim()
  const lineName = line?.trim()
  return operatorName && lineName ? JSON.stringify([operatorName, lineName]) : null
}

export function isSelected<T>(selection: Selection<T>, value: T | null | undefined) {
  return selection === null || (value != null && selection.has(value))
}

export function updateSelection<T>(
  selection: Selection<T>,
  options: readonly T[],
  values: readonly T[],
  checked: boolean,
) {
  const updated = new Set(selection ?? options)
  for (const value of values) {
    if (checked) updated.add(value)
    else updated.delete(value)
  }
  return updated
}

export function filterTrainPositions(positions: LivePositions | null, filters: TrainFilters) {
  if (!positions) return []
  const { services, province, lines } = filters
  if (services === null && province === null && lines === null) return positions.features

  return positions.features.filter(({ properties }) =>
    isSelected(services, properties.service)
    && (province === null || properties.province === province)
    && (lines === null || isSelected(lines, commercialLineKey(properties.operator, properties.line))),
  )
}
