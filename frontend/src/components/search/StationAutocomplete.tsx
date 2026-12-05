import { useState } from 'react'
import { hasControlCharacters, invalidSearchCharacters } from '../../api/http'
import { autocompleteStations, networkRequestError } from '../../api/network'
import { useTrainResource } from '../../hooks/useTrainResource'
import type { StationSuggestion } from '../../types/network'
import { formatOperator } from '../../utils/trainPresentation'

interface StationAutocompleteProps {
  label: string
  onSelect: (station: StationSuggestion) => void
}

const cooldown = { current: 0 }

export default function StationAutocomplete({ label, onSelect }: StationAutocompleteProps) {
  const [input, setInput] = useState('')
  const [dismissed, setDismissed] = useState(false)
  const [chosen, setChosen] = useState<StationSuggestion | null>(null)
  const invalidCharacters = hasControlCharacters(input)
  const validQuery = Array.from(input.trim()).length >= 2
  const key = !chosen && validQuery && !invalidCharacters ? input : null
  const result = useTrainResource(autocompleteStations, key, key, { delay: 350, cooldown })

  return (
    <div className="space-y-2">
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        maxLength={100}
        value={input}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing && !dismissed && result?.data?.length) {
            event.preventDefault()
            setDismissed(true)
          }
        }}
        onChange={(event) => {
          setDismissed(false)
          setChosen(null)
          setInput(event.target.value)
        }}
        className="touch-target w-full rounded-lg border border-app-border bg-app-bg px-3 py-2 text-sm"
      />
      {chosen && <p className="text-xs text-app-muted">{formatOperator(chosen.operator)}</p>}
      {!chosen && invalidCharacters && <p role="status" className="text-xs text-app-warning">{invalidSearchCharacters}</p>}
      {!chosen && !invalidCharacters && !validQuery && <p className="text-xs text-app-muted">Escriu almenys dos caràcters.</p>}
      {key && (
        <div role="status" className="text-xs text-app-muted">
          {result?.error ? networkRequestError(result.error)
            : !result?.data ? 'Cercant estacions…'
            : result.data.length === 0 ? 'No s’ha trobat cap estació.' : null}
        </div>
      )}
      {!dismissed && result?.data && result.data.length > 0 && (
        <ul aria-label="Estacions trobades" className="max-h-64 space-y-1.5 overflow-y-auto">
          {result.data.map((station) => (
            <li key={station.station_id}>
              <button
                type="button"
                onClick={() => {
                  setChosen(station)
                  setInput(station.name)
                  onSelect(station)
                }}
                className="touch-target block w-full rounded-lg border border-app-border bg-app-bg p-2 text-left text-xs hover:bg-app-surface"
              >
                <span className="block font-medium">{station.name}</span>
                <span className="text-app-muted">{formatOperator(station.operator)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
