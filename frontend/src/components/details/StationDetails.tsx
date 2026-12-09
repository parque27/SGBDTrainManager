import { useState } from 'react'
import { Crosshair } from 'lucide-react'
import { networkRequestError } from '../../api/network'
import { useStationActivity } from '../../hooks/useStationActivity'
import { useStationTrainLocation } from '../../hooks/useStationTrainLocation'
import { provinceLabels } from '../../types/filters'
import type { Province } from '../../types/filters'
import type { LivePositions } from '../../types/live'
import type { StationProperties, StationTab } from '../../types/network'
import type { TrainIdentity } from '../../utils/trainIdentity'
import { formatOperator, formatTrainTime, unavailable } from '../../utils/trainPresentation'
import { ApproachingList, DepartureList } from './StationActivityLists'

interface StationDetailsProps {
  station: StationProperties
  coordinates: [number, number] | null
  initialTab: StationTab
  hidden: boolean
  connected: boolean
  minute: string | null
  cycle: number
  epoch: number
  positions: LivePositions | null
  onCenter: () => void
  onReveal: () => void
  onSelectTrain: (train: TrainIdentity) => void
}

const tabs = [
  { id: 'departures', label: 'Pròximes sortides' },
  { id: 'approaching', label: 'Trens que s’acosten' },
] as const

export default function StationDetails({
  station, coordinates, initialTab, hidden, connected, minute, cycle, epoch, positions, onCenter, onReveal, onSelectTrain,
}: StationDetailsProps) {
  const [tab, setTab] = useState(initialTab)
  const [sortByDistance, setSortByDistance] = useState(false)
  const { station_id, name, operator, municipality, province, code } = station
  const { value, error, stale, retryAt } = useStationActivity(station_id, tab, cycle, epoch, connected ? minute : null)
  const location = useStationTrainLocation(JSON.stringify([station_id, tab, cycle, epoch]), connected, positions, onSelectTrain)
  const canLocate = connected && !location.pending
  const retryTime = retryAt ? new Date(retryAt).toISOString() : null
  const fields = [
    ['Operador', formatOperator(operator)],
    ['Municipi', municipality ?? unavailable],
    ['Província', provinceLabels[province as Province] ?? province ?? unavailable],
    ...(code ? [['Codi', code]] : []),
  ]

  return (
    <>
      <p className="font-semibold">{name ?? station_id}</p>
      <dl className="space-y-1 text-sm">
        {fields.map(([label, value]) => (
          <div key={label} className="grid grid-cols-2 gap-3">
            <dt className="text-app-muted">{label}</dt><dd>{value}</dd>
          </div>
        ))}
      </dl>
      <button type="button" onClick={onCenter} disabled={!coordinates} className="touch-target flex items-center gap-2 rounded-lg border border-app-border px-3 py-1.5 text-sm hover:bg-app-surface disabled:opacity-50">
        <Crosshair size={16} aria-hidden="true" /> Centrar estació
      </button>
      {!coordinates && <p className="text-xs text-app-muted">Posició de l’estació no disponible.</p>}
      {hidden && (
        <div className="space-y-1 text-xs">
          <p role="status" className="text-app-warning">L’estació està oculta per la capa o el filtre provincial.</p>
          <button type="button" onClick={onReveal} className="rounded border border-app-border px-2 py-1 hover:bg-app-surface">Fer visible l’estació</button>
        </div>
      )}
      <div role="group" aria-label="Activitat de l’estació" className="flex border-b border-app-border">
        {tabs.map(({ id, label }) => (
          <button
            key={id} type="button" aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className="touch-target flex-1 border-b-2 border-transparent px-1 py-2 text-xs text-app-muted hover:bg-app-surface aria-pressed:border-app-accent aria-pressed:text-app-text"
          >{label}</button>
        ))}
      </div>
      {tab === 'approaching' && (
        <label className="flex items-center justify-between gap-2 text-xs text-app-muted">
          Ordre
          <select
            value={sortByDistance ? 'distance' : 'delay'}
            onChange={(event) => setSortByDistance(event.target.value === 'distance')}
            className="rounded border border-app-border bg-app-bg p-1 text-app-text"
          >
            <option value="delay">Retard</option>
            <option value="distance">Distància en línia recta</option>
          </select>
        </label>
      )}
      <div className="space-y-1 text-xs text-app-muted">
        <p className="min-h-4">{value && <>Minut de la consulta · {value.at
          ? <time dateTime={value.at}>{formatTrainTime(value.at)}</time> : unavailable}</>}</p>
        <p className={`min-h-4 ${error || !connected ? 'text-app-warning' : ''}`}>
          {connected && !error && (!value ? 'Carregant dades del minut simulat…'
            : stale ? 'Actualitzant · últim minut consultat' : 'Actualitzat')}
          <span role="status">
            {!connected ? 'El directe no està disponible.' : error ? (
              <>Error de consulta · {value && 'Dades desactualitzades · '}{networkRequestError(error)}
                {retryTime && <> · Reintent a partir de les <time dateTime={retryTime}>{formatTrainTime(retryTime)}</time></>}
              </>
            ) : null}
          </span>
        </p>
      </div>
      {location.pending && <p role="status" className="text-xs text-app-muted">Localitzant el tren…</p>}
      {location.message && <p role="status" className="text-xs text-app-warning">{location.message}</p>}
      {value?.tab === 'departures' && <DepartureList board={value.data} canLocate={canLocate} onLocate={(id) => void location.locateTrip(id)} />}
      {value?.tab === 'approaching' && (
        <ApproachingList
          result={value.data} coordinates={coordinates}
          sortByDistance={sortByDistance} canLocate={canLocate} onLocate={location.locateTrain}
        />
      )}
    </>
  )
}
