import type { LiveTrain, LivePositions, TrainSearch } from '../../types/live'
import { matchesKnownTrip, matchesTrain } from '../../utils/trainIdentity'
import type { TrainIdentity } from '../../utils/trainIdentity'
import { formatDelay, formatMovement, formatOperator, formatTrainTime } from '../../utils/trainPresentation'
import TrainLineBadge from '../details/TrainLineBadge'

interface TrainSearchResultsProps {
  result: TrainSearch
  expanded: boolean
  query: string
  positions: LivePositions | null
  matchesCycle: boolean
  selection: TrainIdentity | null
  onSelect: (train: LiveTrain) => void
}

export default function TrainSearchResults({ result, expanded, query, positions, matchesCycle, selection, onSelect }: TrainSearchResultsProps) {
  const { simulated_at, total, trains } = result
  const byId = new Map(positions?.features.map(({ properties }) => [properties.train_id, properties]))
  const future = simulated_at && positions && Date.parse(simulated_at) > Date.parse(positions.simulated_at)
  return (
    <div className="mt-3 space-y-2 text-xs">
      <div role="status" className="rounded-md bg-app-panel p-2 text-app-muted">
        <p className="break-all">Consulta · {query}</p>
        <p>{total === 1 ? '1 coincidència' : `${total} coincidències`}{total > trains.length && ` · ${trains.length} mostrades`}</p>
        <p>Minut de la cerca · {formatTrainTime(simulated_at)}</p>
        {total === 0 && <p className="mt-1">No s’ha trobat cap tren.</p>}
        {trains.length > 0 && (!matchesCycle
          ? <p className="mt-1 text-app-warning">La simulació ha retrocedit. Torna a fer la cerca.</p>
          : (!positions || future) && <p className="mt-1">Esperant el snapshot actual per seleccionar un tren…</p>)}
      </div>
      {trains.length > 0 && (
        <ul id="train-search-results" hidden={!expanded} className="max-h-72 space-y-1.5 overflow-y-auto">
          {expanded && trains.map((train) => {
            const current = byId.get(train.train_id)
            const available = Boolean(matchesCycle && !future && current && matchesTrain(train, current))
            const selected = available && selection && matchesKnownTrip(selection, train)
              && current && matchesKnownTrip(selection, current)
            const identifier = train.train_number ?? train.trip_id ?? train.train_id
            return (
              <li key={train.train_id}>
                <button
                  type="button"
                  disabled={!available}
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => onSelect(train)}
                  className={`w-full space-y-1 rounded-lg border p-2 text-left hover:bg-app-surface disabled:opacity-65
                    ${selected ? 'border-app-accent bg-app-accent/10' : 'border-app-border bg-app-bg'}`}
                >
                  <span className="flex flex-wrap items-center gap-1">
                    <TrainLineBadge line={train.line} color={train.color} />
                    <span className="break-all font-medium">{identifier}</span>
                  </span>
                  <span className="block font-medium">{train.headsign || 'Destinació no disponible'}</span>
                  <span className="block text-app-muted">{formatOperator(train.operator)} · {formatDelay(train.delay_s)}</span>
                  <span className="block text-app-muted">{formatMovement(train.movement)}</span>
                  {matchesCycle && positions && !future && !available && (
                    <span className="block text-app-warning">No circula al minut actual.</span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
