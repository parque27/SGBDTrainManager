import { useState } from 'react'
import type { KeyboardEvent } from 'react'
import { ChartNoAxesCombined, ChevronDown, ChevronUp } from 'lucide-react'
import type { RouteCatalog } from '../../utils/routeCatalog'
import DelayEvolution from './DelayEvolution'
import type { EvolutionFilters } from './DelayEvolution'
import DailySummary from './DailySummary'
import LineRankings from './LineRankings'

const tabs = [
  { id: 'summary', label: 'Resum del dia' },
  { id: 'evolution', label: 'Evolució dels retards' },
  { id: 'ranking', label: 'Classificació de línies' },
] as const

type StatsTab = typeof tabs[number]['id']

interface StatsPanelProps {
  alongsideIncidents: boolean
  simulatedAt: string | null
  epoch: number
  catalog: RouteCatalog
  onRetryCatalog: () => void
}

export default function StatsPanel({ alongsideIncidents, simulatedAt, epoch, catalog, onRetryCatalog }: StatsPanelProps) {
  const [expanded, setExpanded] = useState(false)
  const [tab, setTab] = useState<StatsTab>('summary')
  const [filters, setFilters] = useState<EvolutionFilters>({ service: '', operator: '', lineKey: '' })

  function selectTab(next: StatsTab) {
    setTab(next)
    document.getElementById(`stats-tab-${next}`)?.focus()
  }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    selectTab(tabs[next].id)
  }

  return (
    <section aria-labelledby="stats-title" className={`flex shrink-0 flex-col border-t border-app-border bg-app-panel ${alongsideIncidents ? 'max-h-[37dvh]' : 'max-h-[48dvh]'}`}>
      <h2 id="stats-title" className="shrink-0">
        <button
          type="button" onClick={() => setExpanded((open) => !open)} aria-expanded={expanded} aria-controls="stats-content"
          className="flex w-full items-center justify-between gap-3 px-4 py-3 hover:bg-app-surface"
        >
          <span className="flex items-center gap-3 text-left text-sm font-semibold">
            <ChartNoAxesCombined size={18} className="shrink-0 text-app-accent" />
            Estadístiques
          </span>
          {expanded ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
        </button>
      </h2>
      <div id="stats-content" hidden={!expanded} className="min-h-0 overflow-auto border-t border-app-border">
        <div role="tablist" aria-label="Estadístiques" className="flex flex-wrap gap-x-3 border-b border-app-border px-4">
          {tabs.map(({ id, label }, index) => (
            <button key={id} id={`stats-tab-${id}`} type="button" role="tab" aria-selected={tab === id}
              aria-controls={`stats-pane-${id}`} tabIndex={tab === id ? 0 : -1}
              className="border-b-2 border-transparent py-2 text-sm text-app-muted hover:text-app-text aria-selected:border-app-accent aria-selected:text-app-text focus-visible:outline-app-accent"
              onClick={() => setTab(id)} onKeyDown={(event) => onTabKey(event, index)}>
              {label}
            </button>
          ))}
        </div>
        {tabs.map(({ id }) => {
          const active = expanded && tab === id
          return (
            <div key={id} id={`stats-pane-${id}`} role="tabpanel" aria-labelledby={`stats-tab-${id}`}
              hidden={!active} tabIndex={0} className="px-4 py-3 focus-visible:outline-app-accent">
              {id === 'summary' && <DailySummary {...{ active, simulatedAt, epoch }} />}
              {id === 'evolution' && <DelayEvolution {...{ active, simulatedAt, epoch, catalog, onRetryCatalog, filters }} onFilters={setFilters} />}
              {id === 'ranking' && <LineRankings {...{ active, simulatedAt, epoch, catalog }} onEvolution={(line) => {
                setFilters({ service: '', ...line })
                selectTab('evolution')
              }} />}
            </div>
          )
        })}
      </div>
    </section>
  )
}
