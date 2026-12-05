import { useMemo, useState } from 'react'
import { CircleAlert, CircleX, OctagonPause, Timer, TriangleAlert } from 'lucide-react'
import { networkRequestError } from '../../api/network'
import { decodeHtmlEntities } from '../../utils/htmlEntities'
import type { ActiveIncidents, DetectedEvents, Incident, IncidentResource, IncidentsTab } from '../../types/events'
import type { LivePositions, LiveTrain } from '../../types/live'
import type { Route, StationFeature } from '../../types/network'
import {
  detectedLineColor, findDetectedTrain, findIncidentStation, findIncidentTrain, formatDetectedDelay,
  incidentLine, incidentTrainLocation, incidentTypeLabel, incidentTypes, summarizeIncidents,
} from '../../utils/incidents'
import type { IncidentFilter } from '../../utils/incidents'
import { stationCoordinates } from '../../utils/stations'
import type { TrainIdentity } from '../../utils/trainIdentity'
import { formatOperator, formatTrainTime } from '../../utils/trainPresentation'
import TrainLineBadge from '../details/TrainLineBadge'
import PanelHeading from '../layout/PanelHeading'
import type { PanelControls } from '../layout/PanelHeading'

const tabs = { active: 'Incidències actives', detected: 'Retards detectats' } as const
const actionClass = 'touch-target rounded-md border border-app-border px-2.5 py-1 text-xs hover:bg-app-surface focus-visible:outline-app-accent'

interface LocationProps {
  positions: LivePositions | null
  stations: ReadonlyMap<string, StationFeature>
  stationsLoaded: boolean
  stationsFailed: boolean
  onTrain: (train: TrainIdentity) => void
  onTrip: (tripId: string) => void
  onStation: (station: StationFeature, center: boolean) => void
}

interface Props extends LocationProps, PanelControls {
  routes: readonly Route[]
  connected: boolean
  tab: IncidentsTab
  onTab: (tab: IncidentsTab) => void
  active: IncidentResource<ActiveIncidents>
  detected: IncidentResource<DetectedEvents>
}

function TrainLocation({ train, positions, canIdentify, stale, onTrain }: Pick<LocationProps, 'positions' | 'onTrain'> & {
  train?: LiveTrain; canIdentify: boolean; stale: boolean
}) {
  const status = incidentTrainLocation(train, positions)
  if (!stale && train && status === 'available') {
    return <button type="button" className={actionClass} onClick={() => onTrain(train)}>Localitzar tren</button>
  }
  return <p>{!canIdentify ? 'La detecció no identifica el viatge del tren.'
    : stale ? 'Localització en directe no disponible mentre s’actualitza la llista.'
    : status === 'updating' ? 'Actualitzant les posicions dels trens…'
    : status === 'no-position' ? 'El tren circula sense una posició disponible.'
    : 'El tren o viatge no es pot localitzar en aquest minut.'}</p>
}

function TripAction({ tripId, onTrip }: { tripId: string; onTrip: LocationProps['onTrip'] }) {
  return <button type="button" className={actionClass} onClick={() => onTrip(tripId)}>Consultar viatge</button>
}

function StationLocation({ incident, stations, stationsLoaded, stationsFailed, onStation }:
  Pick<LocationProps, 'stations' | 'stationsLoaded' | 'stationsFailed' | 'onStation'> & { incident: Incident }) {
  const station = findIncidentStation(incident, stations)
  return (
    <>
      {station ? (
        <>
          <button type="button" className={actionClass} onClick={() => onStation(station, false)}>Consultar estació</button>
          {stationCoordinates(station.geometry) && (
            <button type="button" className={actionClass} onClick={() => onStation(station, true)}>Centrar estació</button>
          )}
        </>
      ) : incident.station_id && (
        <p>{stationsLoaded ? 'Estació no trobada al catàleg.'
          : stationsFailed ? 'No s’ha pogut carregar el catàleg d’estacions.' : 'Carregant el catàleg d’estacions…'}</p>
      )}
    </>
  )
}

function IncidentCard({ incident, routes, location, snapshotTrains, stale }: {
  incident: Incident
  routes: readonly Route[]
  location: LocationProps
  snapshotTrains: readonly LiveTrain[]
  stale: boolean
}) {
  const line = incidentLine(incident, routes)
  const stationName = incident.station_name || findIncidentStation(incident, location.stations)?.properties.name
  const Icon = incident.type === 'cancellation' ? CircleX : incident.type === 'unexpected_stop' ? OctagonPause : CircleAlert
  const hasTrain = Boolean(incident.train_id || incident.trip_id)
  return (
    <li className="rounded-xl border border-app-border bg-app-bg/50 p-3 text-sm [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="flex items-center gap-2 font-semibold">
          <Icon size={16} aria-hidden="true" className={Icon === CircleX ? 'text-app-error' : 'text-app-warning'} />
          {incidentTypeLabel(incident.type)}
        </h3>
        {incident.operator && <span className="text-xs text-app-muted">{formatOperator(incident.operator)}</span>}
        {line.name && <TrainLineBadge line={line.name} color={line.color} />}
      </div>
      {(stationName || incident.station_id) && <p className="mt-1 text-app-muted">Estació · {stationName || incident.station_id}</p>}
      {incident.details && <p className="mt-1 whitespace-pre-wrap">{decodeHtmlEntities(incident.details)}</p>}
      <div className="mt-2 space-y-0.5 text-xs text-app-muted">
        {incident.start && <p>Inici · <time dateTime={incident.start}>{formatTrainTime(incident.start)}</time></p>}
        <p>Final · {incident.end ? <time dateTime={incident.end}>{formatTrainTime(incident.end)}</time> : 'Sense hora de finalització'}</p>
        {incident.train_id && <p>Tren · {incident.train_id}</p>}
        {incident.trip_id && <p>Viatge · {incident.trip_id}</p>}
      </div>
      {(hasTrain || (!stale && incident.station_id)) && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-app-muted">
        {hasTrain && <TrainLocation {...location} canIdentify stale={stale}
          train={stale ? undefined : findIncidentTrain(incident, snapshotTrains)} />}
        {incident.trip_id && <TripAction tripId={incident.trip_id} onTrip={location.onTrip} />}
        {!stale && incident.station_id && <StationLocation {...location} incident={incident} />}
      </div>}
    </li>
  )
}

export default function IncidentsPanel({
  routes, connected, expanded, maximized, covered, onToggleExpanded, onToggleMaximized, tab, onTab, active, detected, ...location
}: Props) {
  const [filter, setFilter] = useState<IncidentFilter>('all')
  const resource = tab === 'active' ? active : detected
  const { data, error, stale, retryAt } = resource
  const activeSummary = active.data ? summarizeIncidents(active.data, filter) : undefined
  const snapshotTrains = useMemo(() => location.positions?.features.map(({ properties }) => properties) ?? [], [location.positions])

  return (
    <section aria-labelledby="incidents-title" data-maximized={maximized} inert={covered}
      className={`workspace-panel flex min-h-11 max-h-[34dvh] flex-col border-t border-app-border bg-app-panel ${covered ? 'invisible' : ''}`}>
      <PanelHeading id="incidents" label="Incidències" expanded={expanded} maximized={maximized} covered={covered}
        onToggleExpanded={onToggleExpanded} onToggleMaximized={onToggleMaximized}
        icon={<TriangleAlert size={17} aria-hidden="true" className="shrink-0 text-app-warning" />}
        count={active.data && !active.stale && <span className="rounded-full bg-app-warning/10 px-2 py-0.5 text-xs font-medium text-app-warning">{active.data.count} actives</span>} />
      <div id="incidents-content" hidden={!expanded} className="panel-scroll min-h-0 overflow-y-auto overscroll-contain border-t border-app-border px-3 py-2 sm:px-4">
        {expanded && (
          <>
            <div className="incident-toolbar flex flex-wrap items-center gap-x-4 gap-y-2">
              <div role="group" aria-label="Apartats d’incidències" className="flex flex-wrap gap-1">
                {(Object.keys(tabs) as IncidentsTab[]).map((key) => (
                  <button key={key} type="button" aria-pressed={tab === key} onClick={() => onTab(key)}
                    className={`touch-target rounded-md px-2.5 py-1 text-sm hover:bg-app-surface ${tab === key ? 'bg-app-surface text-app-accent underline underline-offset-4' : 'text-app-muted'}`}>
                    {tabs[key]}
                  </button>
                ))}
              </div>
              {tab === 'active' && (
                <label className="flex items-center gap-2 text-xs text-app-muted">
                  Tipus
                  <select value={filter} onChange={(event) => setFilter(event.target.value as IncidentFilter)}
                    className="rounded-md border border-app-border bg-app-bg px-2 py-1 text-app-text">
                    <option value="all">Totes</option>
                    {Object.entries(incidentTypes).map(([type, { filter }]) => <option key={type} value={type}>{filter}</option>)}
                  </select>
                </label>
              )}
            </div>

            {tab === 'detected' && (
              <p className="mt-2 text-xs text-app-muted">
                Fins a 20 deteccions del dia simulat en què un viatge ha arribat a 15 minuts de retard o més. El retard pot haver canviat des de la detecció.
              </p>
            )}
            <div className="my-2 space-y-1 text-xs">
              {data && (
                <p className="text-app-muted">
                  Minut de consulta · <time dateTime={data.simulated_at}>{formatTrainTime(data.simulated_at)}</time>
                  {' · '}{tab === 'active' && activeSummary
                    ? `${activeSummary.total} en total · ${activeSummary.matching} amb el filtre`
                    : `${data.count} deteccions retornades`}
                </p>
              )}
              {!connected && <p role="status" className="text-app-warning">Directe no disponible. Esperant la reconnexió…</p>}
              {connected && Boolean(error) && (
                <p role="status" className="text-app-warning">
                  Error de càrrega · {networkRequestError(error)}{' '}
                  {retryAt && <>Reintent a partir de les <time dateTime={new Date(retryAt).toISOString()}>{formatTrainTime(new Date(retryAt).toISOString())}</time>.</>}
                </p>
              )}
              {stale && <p className="text-app-warning">Dades desactualitzades. {error ? 'Pendent d’una consulta correcta.' : 'Actualitzant al minut simulat…'}</p>}
              {connected && !data && !error && <p className="text-app-muted">Carregant les dades del minut simulat…</p>}
            </div>

            {tab === 'active' && activeSummary && (activeSummary.total === 0 ? (
              <p className="text-sm text-app-muted">Cap incidència activa al minut de consulta.</p>
            ) : activeSummary.matching === 0 ? (
              <p className="text-sm text-app-muted">Cap incidència coincideix amb el tipus seleccionat.</p>
            ) : (
              <ul className="incident-grid grid gap-3 xl:grid-cols-2 2xl:grid-cols-3">
                {activeSummary.incidents.map((incident) => (
                  <IncidentCard key={incident.incident_id} incident={incident} routes={routes}
                    location={location} stale={stale} snapshotTrains={snapshotTrains} />
                ))}
              </ul>
            ))}
            {tab === 'detected' && detected.data && (detected.data.count === 0 ? (
              <p className="text-sm text-app-muted">Cap retard detectat fins al minut de consulta.</p>
            ) : (
              <ul className="incident-grid grid gap-3 xl:grid-cols-2 2xl:grid-cols-3">
                {detected.data.events.map((event) => {
                  const train = findDetectedTrain(event, snapshotTrains)
                  const color = detectedLineColor(event, routes, train)
                  return (
                    <li key={event.id} className="rounded-xl border border-app-border bg-app-bg/50 p-3 text-sm [overflow-wrap:anywhere]">
                      <div className="flex flex-wrap items-center gap-2">
                        {event.line && <TrainLineBadge line={event.line} color={color} />}
                        <strong className="flex items-center gap-1.5 text-app-warning"><Timer size={16} aria-hidden="true" />{formatDetectedDelay(event.delay_s)}</strong>
                      </div>
                      {event.train && <p className="text-xs text-app-muted">Tren · {event.train}</p>}
                      {event.trip && <p className="text-xs text-app-muted">Viatge · {event.trip}</p>}
                      <p className="mt-1 text-xs text-app-muted">
                        Detecció · <time dateTime={event.time}>{formatTrainTime(event.time)}</time>
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-app-muted">
                        <TrainLocation {...location} train={train} canIdentify={Boolean(event.trip)} stale={stale} />
                        {event.trip && <TripAction tripId={event.trip} onTrip={location.onTrip} />}
                      </div>
                    </li>
                  )
                })}
              </ul>
            ))}
          </>
        )}
      </div>
    </section>
  )
}
