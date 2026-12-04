import { Crosshair } from 'lucide-react'
import type { LiveTrain, TrainSearch } from '../../types/live'
import type { DepartureBoard } from '../../types/network'
import { formatDeparture, straightLineKm } from '../../utils/stations'
import { formatDelay, formatMovement, formatOperator } from '../../utils/trainPresentation'
import TrainLineBadge from './TrainLineBadge'

const distanceFormat = new Intl.NumberFormat('ca-ES', { maximumFractionDigits: 2 })

function LocateButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button" disabled={disabled} onClick={onClick}
      className="mt-1 flex items-center gap-1 rounded border border-app-border px-2 py-1 hover:bg-app-surface disabled:opacity-50"
    >
      <Crosshair size={13} aria-hidden="true" /> Localitzar tren
    </button>
  )
}

export function DepartureList({ board, canLocate, onLocate }: {
  board: DepartureBoard
  canLocate: boolean
  onLocate: (tripId: string) => void
}) {
  if (!board.departures.length) return <p className="text-sm text-app-muted">No hi ha pròximes sortides.</p>
  return (
    <ul className="space-y-2 text-xs">
      {board.departures.map((departure) => {
        const { scheduled, estimated, delay } = formatDeparture(departure)
        return (
          <li key={JSON.stringify([departure.trip_id, departure.stop_sequence])} className="space-y-1 rounded-lg border border-app-border bg-app-bg p-2">
            <div className="flex flex-wrap items-center gap-1">
              <TrainLineBadge line={departure.line} color={departure.color} />
              {departure.train_number && <span>Tren {departure.train_number}</span>}
              <span className="text-app-muted">{formatOperator(departure.operator)}</span>
            </div>
            <p className="font-medium">{departure.headsign || 'Destinació no disponible'}</p>
            <dl className="space-y-0.5 text-app-muted">
              <div className="flex justify-between gap-2"><dt>Programada</dt><dd><time dateTime={departure.departure_time}>{scheduled}</time></dd></div>
              <div className="flex justify-between gap-2"><dt>Estimada</dt><dd><time dateTime={departure.estimated}>{estimated}</time></dd></div>
            </dl>
            <p className="text-app-muted">{delay}</p>
            <LocateButton disabled={!canLocate} onClick={() => onLocate(departure.trip_id)} />
          </li>
        )
      })}
    </ul>
  )
}

export function ApproachingList({ result, coordinates, sortByDistance, canLocate, onLocate }: {
  result: TrainSearch
  coordinates: [number, number] | null
  sortByDistance: boolean
  canLocate: boolean
  onLocate: (train: LiveTrain) => void
}) {
  if (!result.trains.length) return <p className="text-sm text-app-muted">Cap tren té aquesta estació com a pròxima parada.</p>
  const rows = result.trains.map((train) => ({
    train,
    distance: coordinates ? straightLineKm(coordinates, [train.lon ?? NaN, train.lat ?? NaN]) : null,
  }))
  if (sortByDistance) {
    rows.sort((left, right) => (left.distance ?? Infinity) - (right.distance ?? Infinity))
  }
  return (
    <>
      {result.total > rows.length && <p className="text-xs text-app-muted">{rows.length} de {result.total} trens</p>}
      <ul className="space-y-2 text-xs">
        {rows.map(({ train, distance }) => (
          <li key={train.train_id} className="space-y-1 rounded-lg border border-app-border bg-app-bg p-2">
            <div className="flex flex-wrap items-center gap-1">
              <TrainLineBadge line={train.line} color={train.color} />
              {train.train_number && <span>Tren {train.train_number}</span>}
              <span className="text-app-muted">{formatOperator(train.operator)}</span>
            </div>
            <p className="font-medium">{train.headsign || 'Destinació no disponible'}</p>
            <p className="text-app-muted">{formatMovement(train.movement)} · {train.delay_s == null ? 'Retard desconegut' : formatDelay(train.delay_s)}</p>
            <p className="text-app-muted">Distància en línia recta · {distance === null ? 'No disponible' : `${distanceFormat.format(distance)} km`}</p>
            <LocateButton disabled={!canLocate} onClick={() => onLocate(train)} />
          </li>
        ))}
      </ul>
    </>
  )
}
