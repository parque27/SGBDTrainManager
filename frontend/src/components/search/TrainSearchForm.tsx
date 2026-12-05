import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Search } from 'lucide-react'
import { hasControlCharacters, invalidSearchCharacters, requestErrorMessage } from '../../api/http'
import { searchTrains, trainRetryWait } from '../../api/trains'
import type { LivePositions, LiveTrain, TrainSearch } from '../../types/live'
import type { StationSuggestion, StationTab } from '../../types/network'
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
  onSelect: (train: LiveTrain) => void
  onSelectStation: (station: StationSuggestion, tab: StationTab) => void
}

type SearchState =
  | { status: 'idle' | 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; result: TrainSearch; cycle: number }

export default function TrainSearchForm({ positions, cycle, onSelect, onSelectStation }: TrainSearchProps) {
  const [mode, setMode] = useState<SearchMode>('train_number')
  const [input, setInput] = useState('')
  const [state, setState] = useState<SearchState>({ status: 'idle' })
  const active = useRef<AbortController | null>(null)
  const retryAt = useRef(0)

  useEffect(() => () => active.current?.abort(), [])

  const stationMode = mode === 'departures' || mode === 'approaching' ? mode : null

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
      if (!request.signal.aborted) setState({ status: 'ready', result, cycle })
    } catch (error) {
      if (request.signal.aborted) return
      const wait = trainRetryWait(error)
      if (wait != null) retryAt.current = Date.now() + wait
      const retry = wait ? ` Torna-ho a provar d’aquí a ${Math.ceil(wait / 1000)} s.` : ''
      setState({ status: 'error', message: requestErrorMessage(error) + retry })
    }
  }

  return (
    <section aria-labelledby="train-search-heading">
      <h3 id="train-search-heading" className="mb-3 text-sm font-semibold">El meu tren</h3>
      <form className="space-y-2" onSubmit={(event) => void submit(event)}>
        <label className="block space-y-1 text-xs text-app-muted">
          <span>Mode de cerca</span>
          <select
            value={mode}
            onChange={(event) => {
              active.current?.abort()
              setState({ status: 'idle' })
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
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-app-border px-3 py-2 text-sm hover:bg-app-surface disabled:opacity-50"
            >
              <Search size={16} aria-hidden="true" /> Cerca
            </button>
          </>
        )}
      </form>
      {state.status === 'loading' && <p role="status" className="mt-2 text-xs text-app-muted">Cercant trens…</p>}
      {state.status === 'error' && <p role="alert" className="mt-2 text-xs text-amber-300">{state.message}</p>}
      {state.status === 'ready' && (
        <TrainSearchResults result={state.result} positions={positions} matchesCycle={state.cycle === cycle} onSelect={onSelect} />
      )}
    </section>
  )
}
