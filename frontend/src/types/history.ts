export interface ReliabilityQuery {
  trainNumber: string
  days: number
  refDate: string
}

export interface Reliability {
  train_number: string
  dies_analitzats: number
  viatges: number
  viatges_amb_retard: number
  percentatge_retard: number | null
  percentatge_puntualitat: number | null
  ref_date: string | null
}
