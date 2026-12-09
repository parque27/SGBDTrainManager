import { requestErrorMessage } from '../../api/http'
import { formatDelayDate } from '../../utils/delaySeries'

export const statsSelectClass = 'touch-target mt-1 block w-full min-w-0 rounded-md border border-app-border bg-app-bg px-2 py-1.5 text-sm text-app-text focus-visible:outline-app-accent disabled:opacity-60'

interface StatsQueryStatusProps {
  connected: boolean
  hasData: boolean
  error?: unknown
  retrying?: boolean
  waitingForClock?: boolean
  behind?: boolean
  stale: boolean
}

export function StatsQueryStatus({ connected, hasData, error, retrying, waitingForClock, behind, stale }: StatsQueryStatusProps) {
  const notice = !connected ? 'Esperant la connexió amb la simulació…'
    : error ? `Error de consulta · ${hasData ? 'Dades desactualitzades · ' : ''}${requestErrorMessage(error)}${retrying ? ' Es tornarà a provar després de l’espera.' : ''}`
    : behind ? 'El servidor ha retornat dades d’un minut anterior.'
    : retrying ? 'Esperant per tornar a consultar el servidor…'
    : null
  const progress = !hasData ? 'Carregant les estadístiques…'
    : stale || waitingForClock ? 'Actualitzant…' : 'Actualitzat'

  return (
    <p className={`text-xs ${notice ? 'text-app-warning' : 'text-app-muted'}`}>
      {!notice && progress}
      <span role="status">{notice}</span>
    </p>
  )
}

export function StatsStatus({ data, ...status }: Omit<StatsQueryStatusProps, 'hasData'> & { data?: { simulated_at: string } }) {
  return (
    <>
      {data && (
        <p className="text-xs text-app-muted">
          Minut de referència ·{' '}
          <time dateTime={data.simulated_at}>{formatDelayDate(Date.parse(data.simulated_at))}</time>
          {' · Hora de Barcelona'}
        </p>
      )}
      <StatsQueryStatus {...status} hasData={Boolean(data)} />
    </>
  )
}
