export const serviceLabels = {
  rodalies: 'Rodalies',
  regional: 'Regionals',
  long_distance: 'Llarga distància',
  fgc: 'FGC',
}

export type Service = keyof typeof serviceLabels
export const services = Object.keys(serviceLabels) as Service[]

export const provinceLabels = {
  BARCELONA: 'Barcelona',
  GIRONA: 'Girona',
  LLEIDA: 'Lleida',
  TARRAGONA: 'Tarragona',
}

export type Province = keyof typeof provinceLabels

// null allows all values, including ones absent from the selector.
export type Selection<T> = ReadonlySet<T> | null

export interface TrainFilters {
  services: Selection<string>
  province: Province | null
  lines: Selection<string>
}

export const initialTrainFilters: TrainFilters = {
  services: null,
  province: null,
  lines: null,
}
