import { lazy, Suspense, useMemo, useState } from 'react'
import { getTrip, getTripDelays, tripRequestError } from '../../api/trips'
import { useTripResource } from '../../hooks/useTripResource'
import { serviceLabels } from '../../types/filters'
import type { Service } from '../../types/filters'
import type { TripStop } from '../../types/history'
import type { StationFeature } from '../../types/network'
import { formatDelay, formatOperator, formatTrainTime, unavailable } from '../../utils/trainPresentation'
import { tripDelayPoints, tripStopStatus } from '../../utils/tripHistory'
import TrainLineBadge from './TrainLineBadge'

const TripDelayChart = lazy(() => import('../charts/TripDelayChart'))

function TripRequestStatus({ error, waiting, missing, retry, loading }: {
  error?: unknown; waiting: boolean; missing: boolean; retry: () => void; loading: string
}) {
  if (!error) return <p role="status" className="text-sm text-app-muted">{loading}</p>
  return (
    <div className="space-y-1 text-sm">
      <p role="status" className="text-app-warning">{tripRequestError(error)}</p>
      {!missing && <button type="button" className="underline disabled:opacity-60" disabled={waiting} onClick={retry}>
        {waiting ? 'Espera abans de reintentar…' : 'Reintentar'}
      </button>}
    </div>
  )
}

function TripDelaysSection({ tripId }: { tripId: string }) {
  const [expanded, setExpanded] = useState(false)
  const resource = useTripResource(getTripDelays, tripId, expanded)
  const points = useMemo(() => tripDelayPoints(resource.data?.delays ?? []), [resource.data])

  return (
    <section className="space-y-2 border-t border-app-border pt-3">
      <button type="button" aria-expanded={expanded} aria-controls="trip-delay-content"
        className="touch-target w-full rounded-md border border-app-border px-2 py-1.5 text-left text-sm hover:bg-app-surface"
        onClick={() => setExpanded((open) => !open)}>
        Evolució del retard
      </button>
      <div id="trip-delay-content" hidden={!expanded}>
        {expanded && (!resource.data ? <TripRequestStatus {...resource} loading="Carregant els retards del viatge…" />
          : points.some(({ minutes }) => minutes !== null) ? (
            <Suspense fallback={<p role="status">Carregant el gràfic…</p>}>
              <TripDelayChart points={points} />
            </Suspense>
          )
          : <p role="status" className="text-sm text-app-muted">
            {resource.data.delays.length ? 'Les observacions no contenen retards numèrics.' : 'No hi ha observacions de retard per a aquest viatge.'}
          </p>)}
      </div>
    </section>
  )
}

function TripStopDetails({ stop, stationName }: { stop: TripStop; stationName?: string | null }) {
  const status = tripStopStatus(stop)
  return (
    <li className="space-y-1 rounded-lg border border-app-border bg-app-bg px-2.5 py-2">
      <h4 className="text-sm font-medium">{stop.station_name || stationName || stop.station_id || 'Estació desconeguda'}</h4>
      <dl className="grid grid-cols-2 gap-x-2 gap-y-1 text-xs tabular-nums">
        <div><dt className="text-app-muted">Arribada prevista</dt><dd>{formatTrainTime(stop.arrival_time)}</dd></div>
        <div><dt className="text-app-muted">Sortida prevista</dt><dd>{formatTrainTime(stop.departure_time)}</dd></div>
        <div><dt className="text-app-muted">Arribada observada</dt><dd>{formatTrainTime(stop.observed_arrival)}</dd></div>
        <div><dt className="text-app-muted">Retard observat</dt><dd>{formatDelay(stop.delay_s)}</dd></div>
      </dl>
      {status && <p className="text-xs text-app-muted">{status}</p>}
    </li>
  )
}

export default function TripDetails({ tripId, stations }: { tripId: string; stations: ReadonlyMap<string, StationFeature> }) {
  const resource = useTripResource(getTrip, tripId)
  const trip = resource.data
  const stops = useMemo(() => trip?.stops.toSorted((a, b) => a.stop_sequence - b.stop_sequence), [trip])
  const service = trip?.service
  const serviceName = service && Object.hasOwn(serviceLabels, service) ? serviceLabels[service as Service] : service
  return (
    <>
      <p className="break-all text-xs text-app-muted">Viatge · {tripId}</p>
      <p className="text-xs text-app-muted">
        Registre històric complet del viatge. Pot incloure dades posteriors al minut simulat actual.
      </p>
      {trip && stops ? (
        <>
          <TrainLineBadge line={trip.line} color={trip.color} />
          <dl className="space-y-1 break-words text-sm">
            <div><dt className="inline text-app-muted">Operador · </dt><dd className="inline">{formatOperator(trip.operator)}</dd></div>
            <div><dt className="inline text-app-muted">Servei · </dt><dd className="inline">{serviceName || unavailable}</dd></div>
            <div><dt className="inline text-app-muted">Tren · </dt><dd className="inline">{trip.train_number ?? unavailable}</dd></div>
            <div><dt className="inline text-app-muted">Destinació · </dt><dd className="inline">{trip.headsign || unavailable}</dd></div>
            <div><dt className="inline text-app-muted">Data de servei · </dt><dd className="inline">
              {trip.service_date ? <time dateTime={trip.service_date}>{trip.service_date.split('-').reverse().join('/')}</time> : unavailable}
            </dd></div>
            <div><dt className="inline text-app-muted">Arribades observades · </dt><dd className="inline">{trip.stops_observed} de {stops.length}</dd></div>
            <div><dt className="inline text-app-muted">Últim retard observat · </dt><dd className="inline">{formatDelay(trip.last_delay_s)}</dd></div>
          </dl>
          <TripDelaysSection tripId={tripId} />
          <section aria-labelledby="trip-stops-title" className="space-y-2 border-t border-app-border pt-3">
            <h3 id="trip-stops-title" className="text-sm font-semibold">Parades · hora de Barcelona</h3>
            {stops.length ? <ol className="space-y-2">
              {stops.map((stop) => <TripStopDetails key={stop.stop_sequence} stop={stop}
                stationName={stop.station_id ? stations.get(stop.station_id)?.properties.name : undefined} />)}
            </ol> : <p className="text-sm text-app-muted">El registre no conté parades.</p>}
          </section>
        </>
      ) : <TripRequestStatus {...resource} loading="Carregant el viatge històric…" />}
    </>
  )
}
