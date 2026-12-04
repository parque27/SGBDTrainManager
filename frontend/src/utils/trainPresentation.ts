const timeFormat = new Intl.DateTimeFormat('ca-ES', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Europe/Madrid',
})
const numberFormat = new Intl.NumberFormat('ca-ES', { maximumFractionDigits: 1 })

export const unavailable = 'No disponible'

export function formatTrainTime(time?: string | null) {
  const timestamp = time ? Date.parse(time) : NaN
  return Number.isFinite(timestamp) ? timeFormat.format(timestamp) : unavailable
}

export function formatMovement(movement?: string | null) {
  switch (movement) {
    case 'moving': return 'En moviment'
    case 'stopped_station': return 'Aturat en estació'
    case 'stopped_line': return 'Aturat en via'
    default: return unavailable
  }
}

export function formatDelay(delay?: number | null) {
  if (delay == null || !Number.isFinite(delay)) return unavailable
  if (delay === 0) return 'Puntual'
  const seconds = Math.abs(delay)
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  const duration = [minutes ? `${minutes} min` : '', remainder ? `${remainder} s` : ''].filter(Boolean).join(' ')
  return `${duration} ${delay < 0 ? 'd’avançament' : 'de retard'}`
}

export function formatSpeed(speed?: number | null) {
  return speed == null || !Number.isFinite(speed) ? unavailable : `${numberFormat.format(speed)} km/h`
}

export function formatOperator(operator?: string | null) {
  return operator === 'renfe' || operator === 'fgc' ? operator.toUpperCase() : operator || unavailable
}
