import { useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, TriangleAlert } from 'lucide-react'
import { networkRequestError } from '../../api/network'
import { decodeHtmlEntities } from '../../utils/htmlEntities'
import type { ActiveIncidents, DetectedEvents, Incident, IncidentResource, IncidentsTab } from '../../types/events'
import type { LivePositions } from '../../types/live'
import type { Route, StationFeature } from '../../types/network'
import {
  findIncidentStation, findIncidentTrain, formatDetectedDelay, incidentLine, incidentTypeLabel, incidentTypes, summarizeIncidents,
} from '../../utils/incidents'
import type { IncidentFilter } from '../../utils/incidents'
import { stationCoordinates } from '../../utils/stations'
import type { TrainIdentity } from '../../utils/trainIdentity'
import { formatOperator, formatTrainTime } from '../../utils/trainPresentation'
import TrainLineBadge from '../details/TrainLineBadge'
import { toTrainGeoJson } from '../map/trainGeoJson'

const tabs = { active: 'Incidències actives', detected: 'Retards detectats' } as const
const actionClass = 'rounded-md border border-app-border px-2.5 py-1 text-xs hover:bg-app-surface focus-visible:outline-app-accent'

interface LocationProps {
  positions: LivePositions | null
  stations: ReadonlyMap<string, StationFeature>
  stationsLoaded: boolean
  stationsFailed: boolean
  onTrain: (train: TrainIdentity) => void
  onStation: (station: StationFeature, center: boolean) => void
}

interface Props extends LocationProps {
  routes: readonly Route[]
  connected: boolean
  expanded: boolean
  onToggleExpanded: () => void
  tab: IncidentsTab
  onTab: (tab: IncidentsTab) => void
  active: IncidentResource<ActiveIncidents>
  detected: IncidentResource<DetectedEvents>
}

function IncidentLocation({
  incident, positions, snapshotTrains, stations, stationsLoaded, stationsFailed, onTrain, onStation,
}: LocationProps & { incident: Incident; snapshotTrains: readonly TrainIdentity[] }) {
  const hasTrain = Boolean(incident.train_id || incident.trip_id)
  const train = hasTrain ? findIncidentTrain(incident, snapshotTrains) : undefined
  const position = train && positions?.features.find(({ properties }) => properties === train)
  const canLocateTrain = position && toTrainGeoJson([position]).features.length > 0
  const station = findIncidentStation(incident, stations)

  if (!hasTrain && !incident.station_id) return null

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-app-muted">
      {hasTrain && (canLocateTrain
        ? <button type="button" className={actionClass} onClick={() => onTrain(train)}>Localitzar tren</button>
        : <p>{!positions ? 'Actualitzant les posicions dels trens…' : position
          ? 'El tren circula sense una posició disponible.'
          : 'El tren o viatge no es pot localitzar en aquest minut.'}</p>)}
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
    </div>
  )
}

function IncidentCard({ incident, routes, location, snapshotTrains }: {
  incident: Incident
  routes: readonly Route[]
  location?: LocationProps
  snapshotTrains: readonly TrainIdentity[]
}) {
  const line = incidentLine(incident, routes)
  const stationName = incident.station_name || (location && findIncidentStation(incident, location.stations)?.properties.name)
  return (
    <li className="rounded-lg border border-app-border bg-app-bg/40 p-3 text-sm [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="font-semibold">{incidentTypeLabel(incident.type)}</h3>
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
      {location && <IncidentLocation {...location} incident={incident} snapshotTrains={snapshotTrains} />}
    </li>
  )
}

export default function IncidentsPanel({
  routes, connected, expanded, onToggleExpanded, tab, onTab, active, detected, ...location
}: Props) {
  const [filter, setFilter] = useState<IncidentFilter>('all')
  const resource = tab === 'active' ? active : detected
  const { data, error, stale, retryAt } = resource
  const activeSummary = active.data ? summarizeIncidents(active.data, filter) : undefined
  const snapshotTrains = useMemo(() => location.positions?.features.map(({ properties }) => properties) ?? [], [location.positions])
  const Chevron = expanded ? ChevronDown : ChevronUp

  return (
    <section aria-labelledby="incidents-title" className="flex min-h-11 max-h-[34dvh] flex-col border-t border-app-border bg-app-panel">
      <h2 id="incidents-title" className="shrink-0">
        <button type="button" aria-expanded={expanded} aria-controls="incidents-content"
          onClick={onToggleExpanded} className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm font-semibold hover:bg-app-surface">
          <TriangleAlert size={16} aria-hidden="true" className="text-amber-300" />
          Incidències
          {active.data && !active.stale && <span className="text-xs font-normal text-app-muted">{active.data.count} actives</span>}
          <Chevron size={16} aria-hidden="true" className="ml-auto text-app-muted" />
        </button>
      </h2>
      <div id="incidents-content" hidden={!expanded} className="min-h-0 overflow-y-auto border-t border-app-border px-4 py-2">
        {expanded && (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div role="group" aria-label="Apartats d’incidències" className="flex flex-wrap gap-1">
                {(Object.keys(tabs) as IncidentsTab[]).map((key) => (
                  <button key={key} type="button" aria-pressed={tab === key} onClick={() => onTab(key)}
                    className={`rounded-md px-2.5 py-1 text-sm hover:bg-app-surface ${tab === key ? 'bg-app-surface text-app-accent' : 'text-app-muted'}`}>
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
            <div role="status" className="my-2 space-y-1 text-xs">
              {data && (
                <p className="text-app-muted">
                  Minut de consulta · <time dateTime={data.simulated_at}>{formatTrainTime(data.simulated_at)}</time>
                  {' · '}{tab === 'active' && activeSummary
                    ? `${activeSummary.total} en total · ${activeSummary.matching} amb el filtre`
                    : `${data.count} deteccions retornades`}
                </p>
              )}
              {!connected && <p className="text-amber-300">Directe no disponible. Esperant la reconnexió…</p>}
              {connected && Boolean(error) && (
                <p className="text-amber-300">
                  Error de càrrega · {networkRequestError(error)}{' '}
                  {retryAt && <>Reintent a partir de les <time dateTime={new Date(retryAt).toISOString()}>{formatTrainTime(new Date(retryAt).toISOString())}</time>.</>}
                </p>
              )}
              {stale && <p className="text-amber-300">Dades desactualitzades. {error ? 'Pendent d’una consulta correcta.' : 'Actualitzant al minut simulat…'}</p>}
              {connected && !data && !error && <p className="text-app-muted">Carregant les dades del minut simulat…</p>}
            </div>

            {tab === 'active' && activeSummary && (activeSummary.total === 0 ? (
              <p className="text-sm text-app-muted">Cap incidència activa al minut de consulta.</p>
            ) : activeSummary.matching === 0 ? (
              <p className="text-sm text-app-muted">Cap incidència coincideix amb el tipus seleccionat.</p>
            ) : (
              <ul className="grid gap-2 xl:grid-cols-2 2xl:grid-cols-3">
                {activeSummary.incidents.map((incident) => (
                  <IncidentCard key={incident.incident_id} incident={incident} routes={routes}
                    location={!stale ? location : undefined} snapshotTrains={snapshotTrains} />
                ))}
              </ul>
            ))}
            {tab === 'detected' && detected.data && (detected.data.count === 0 ? (
              <p className="text-sm text-app-muted">Cap retard detectat fins al minut de consulta.</p>
            ) : (
              <ul className="grid gap-2 xl:grid-cols-2 2xl:grid-cols-3">
                {detected.data.events.map((event) => (
                  <li key={event.id} className="rounded-lg border border-app-border bg-app-bg/40 p-3 text-sm [overflow-wrap:anywhere]">
                    <div className="flex flex-wrap items-center gap-2">
                      {event.line && <TrainLineBadge line={event.line} />}
                      <strong>{formatDetectedDelay(event.delay_s)}</strong>
                    </div>
                    {event.train && <p className="text-xs text-app-muted">Tren · {event.train}</p>}
                    {event.trip && <p className="text-xs text-app-muted">Viatge · {event.trip}</p>}
                    <p className="mt-1 text-xs text-app-muted">
                      Detecció · <time dateTime={event.time}>{formatTrainTime(event.time)}</time>
                    </p>
                  </li>
                ))}
              </ul>
            ))}
          </>
        )}
      </div>
    </section>
  )
}
