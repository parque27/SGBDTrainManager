import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Search } from 'lucide-react'
import { hasControlCharacters, invalidSearchCharacters, requestErrorMessage } from '../../api/http'
import { searchTrains, trainRetryWait } from '../../api/trains'
import type { LivePositions, LiveTrain, TrainSearch } from '../../types/live'
import type { StationSuggestion, StationTab } from '../../types/network'
import type { TrainIdentity } from '../../utils/trainIdentity'
import StationAutocomplete from './StationAutocomplete'
import TrainSearchResults from './TrainSearchResults'

const modes = {
  train_number: 'Número de tren',
  q: 'Destinació',
  trip_id: 'Identificador de viatge',
  departures: 'Estació de sortida',
  approaching: 'Pròxima estació',
}
type SearchMode = keyof typeof modes

export interface TrainSearchProps {
  positions: LivePositions | null
  cycle: number
  selection: TrainIdentity | null
  onSelect: (train: LiveTrain) => void
  onSelectStation: (station: StationSuggestion, tab: StationTab) => void
}

type SearchState =
  | { status: 'idle' | 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; result: TrainSearch; cycle: number; query: string }

export default function TrainSearchForm({ positions, cycle, selection, onSelect, onSelectStation }: TrainSearchProps) {
  const [mode, setMode] = useState<SearchMode>('train_number')
  const [input, setInput] = useState('')
  const [state, setState] = useState<SearchState>({ status: 'idle' })
  const [expanded, setExpanded] = useState(true)
  const active = useRef<AbortController | null>(null)
  const retryAt = useRef(0)

  useEffect(() => () => active.current?.abort(), [])

  const stationMode = mode === 'departures' || mode === 'approaching' ? mode : null

  function clearResults() {
    active.current?.abort()
    active.current = null
    setState({ status: 'idle' })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = input
    if (stationMode) return
    if (hasControlCharacters(value)) {
      active.current?.abort()
      setState({ status: 'error', message: invalidSearchCharacters })
      return
    }
    if (!value.trim()) return
    active.current?.abort()
    if (retryAt.current > Date.now()) {
      const seconds = Math.ceil((retryAt.current - Date.now()) / 1000)
      setState({ status: 'error', message: `Torna a provar la cerca d’aquí a ${seconds} s.` })
      return
    }
    if (mode === 'q' && (Array.from(value).length > 100 || !/[\p{L}\p{N}_]{2}/u.test(value))) {
      setState({ status: 'error', message: 'Introdueix una destinació de fins a 100 caràcters amb almenys dos caràcters seguits d’una paraula.' })
      return
    }
    if (mode !== 'q' && value.includes(',')) {
      setState({ status: 'error', message: 'Introdueix un sol identificador per cerca.' })
      return
    }

    const request = new AbortController()
    active.current = request
    setState({ status: 'loading' })
    try {
      const result = await searchTrains({ [mode]: value, limit: 50 }, request.signal)
      if (!request.signal.aborted) {
        setExpanded(true)
        setState({ status: 'ready', result, cycle, query: value })
      }
    } catch (error) {
      if (request.signal.aborted) return
      const wait = trainRetryWait(error)
      if (wait != null) retryAt.current = Date.now() + wait
      const retry = wait ? ` Torna-ho a provar d’aquí a ${Math.ceil(wait / 1000)} s.` : ''
      setState({ status: 'error', message: requestErrorMessage(error) + retry })
    }
  }

  return (
    <section aria-labelledby="train-search-heading" className="rounded-xl border border-app-border bg-app-surface/50 p-3">
      <h3 id="train-search-heading" className="mb-3 text-sm font-semibold">El meu tren</h3>
      <form className="space-y-2" onSubmit={(event) => void submit(event)}>
        <label className="block space-y-1 text-xs text-app-muted">
          <span>Mode de cerca</span>
          <select
            value={mode}
            onChange={(event) => {
              clearResults()
              setMode(event.target.value as SearchMode)
            }}
            className="w-full rounded-lg border border-app-border bg-app-bg px-3 py-2 text-sm text-app-text"
          >
            {Object.entries(modes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        {stationMode ? (
          <StationAutocomplete
            key={stationMode}
            label={modes[stationMode]}
            onSelect={(station) => onSelectStation(station, stationMode)}
          />
        ) : (
          <>
            <input
              type="search"
              aria-label={modes[mode]}
              placeholder={modes[mode]}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              className="w-full rounded-lg border border-app-border bg-app-bg px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={!input.trim()}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-app-accent px-3 py-2 text-sm font-bold text-app-on-accent not-disabled:hover:brightness-110 disabled:bg-app-surface disabled:text-app-muted"
            >
              <Search size={16} aria-hidden="true" /> Cerca
            </button>
          </>
        )}
      </form>
      {state.status === 'loading' && <p role="status" className="mt-2 text-xs text-app-muted">Cercant trens…</p>}
      {state.status === 'error' && <p role="alert" className="mt-2 text-xs text-app-warning">{state.message}</p>}
      {state.status !== 'idle' && <div className="mt-2 flex flex-wrap gap-2 text-xs">
        {state.status === 'ready' && state.result.trains.length > 0 && (
          <button type="button" aria-expanded={expanded} aria-controls="train-search-results"
            className="rounded-md border border-app-border px-2 py-1 hover:bg-app-surface"
            onClick={() => setExpanded((open) => !open)}>
            {expanded ? 'Plegar resultats' : 'Desplegar resultats'}
          </button>
        )}
        <button type="button" className="rounded-md border border-app-border px-2 py-1 hover:bg-app-surface"
          onClick={clearResults}>Netejar resultats</button>
      </div>}
      {state.status === 'ready' && (
        <TrainSearchResults result={state.result} query={state.query} expanded={expanded}
          positions={positions} matchesCycle={state.cycle === cycle} selection={selection} onSelect={onSelect} />
      )}
    </section>
  )
}
