import { requestErrorMessage } from '../../api/http'
import { formatDelayDate } from '../../utils/delaySeries'

export const statsSelectClass = 'touch-target mt-1 block w-full min-w-0 rounded-md border border-app-border bg-app-bg px-2 py-1.5 text-sm text-app-text focus-visible:outline-app-accent disabled:opacity-60'

interface StatsStatusProps {
  connected: boolean
  data?: { simulated_at: string }
  error?: unknown
  retrying?: boolean
  waitingForClock?: boolean
  behind?: boolean
  stale: boolean
}

export function StatsStatus({ connected, data, error, retrying, waitingForClock, behind, stale }: StatsStatusProps) {
  const message = !connected ? 'Esperant la connexió amb la simulació…'
    : error ? requestErrorMessage(error)
    : behind ? 'El servidor ha retornat dades d’un minut anterior.'
    : waitingForClock ? 'Esperant la confirmació del minut simulat…'
    : retrying ? 'Esperant per tornar a consultar el servidor…'
    : !data ? 'Carregant les estadístiques…' : null

  return (
    <>
      {data && (
        <p data-stale={stale} className={`text-xs ${stale ? 'text-app-warning' : 'text-app-muted'}`}>
          {stale ? 'Dades desactualitzades · ' : 'Minut de referència · '}
          <time dateTime={data.simulated_at}>{formatDelayDate(Date.parse(data.simulated_at))}</time>
          {' · Hora de Barcelona'}
        </p>
      )}
      {message && <p role="status" className={`text-sm ${error ? 'text-app-warning' : 'text-app-muted'}`}>
        {message}{Boolean(error && retrying) && ' Es tornarà a provar després de l’espera.'}
      </p>}
    </>
  )
}
