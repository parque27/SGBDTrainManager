import { useState } from 'react'
import type { KeyboardEvent } from 'react'
import { ChartNoAxesCombined } from 'lucide-react'
import type { RouteCatalog } from '../../utils/routeCatalog'
import DelayEvolution from './DelayEvolution'
import type { EvolutionFilters } from './DelayEvolution'
import DailySummary from './DailySummary'
import LineRankings from './LineRankings'
import PanelHeading from '../layout/PanelHeading'
import type { PanelControls } from '../layout/PanelHeading'

const tabs = [
  { id: 'summary', label: 'Resum del dia' },
  { id: 'evolution', label: 'Evolució dels retards' },
  { id: 'ranking', label: 'Classificació de línies' },
] as const

type StatsTab = typeof tabs[number]['id']

interface StatsPanelProps extends PanelControls {
  alongsideIncidents: boolean
  queryExpanded: boolean
  requested: boolean
  simulatedAt: string | null
  epoch: number
  catalog: RouteCatalog
  onRetryCatalog: () => void
}

export default function StatsPanel({ alongsideIncidents, queryExpanded, requested, simulatedAt, epoch, catalog, onRetryCatalog, ...controls }: StatsPanelProps) {
  const { expanded, maximized, covered } = controls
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
    <section aria-labelledby="stats-title" data-maximized={maximized} inert={covered}
      className={`workspace-panel stats-panel flex shrink-0 flex-col border-t border-app-border bg-app-panel ${covered ? 'invisible' : ''} ${alongsideIncidents ? 'max-h-[36dvh]' : 'max-h-[47dvh]'}`}>
      <PanelHeading id="stats" label="Estadístiques" icon={<ChartNoAxesCombined size={17} aria-hidden="true" className="shrink-0 text-app-accent" />} {...controls} />
      <div id="stats-content" hidden={!expanded} className="panel-scroll min-h-0 overflow-y-auto overscroll-contain border-t border-app-border">
        <div role="tablist" aria-label="Estadístiques" className="stats-tabs flex shrink-0 gap-x-3 border-b border-app-border px-3 sm:px-4">
          {tabs.map(({ id, label }, index) => (
            <button key={id} id={`stats-tab-${id}`} type="button" role="tab" aria-selected={tab === id}
              aria-controls={`stats-pane-${id}`} tabIndex={tab === id ? 0 : -1}
              className="touch-target border-b-2 border-transparent py-2 text-sm text-app-muted hover:text-app-text aria-selected:border-app-accent aria-selected:text-app-text focus-visible:outline-app-accent"
              onClick={() => setTab(id)} onKeyDown={(event) => onTabKey(event, index)}>
              {label}
            </button>
          ))}
        </div>
        {tabs.map(({ id }) => {
          const active = requested && tab === id
          const enabled = expanded && tab === id
          const suspended = covered || !queryExpanded
          return (
            <div key={id} id={`stats-pane-${id}`} role="tabpanel" aria-labelledby={`stats-tab-${id}`}
              hidden={!enabled} tabIndex={0} className={`stats-pane px-3 py-3 focus-visible:outline-app-accent sm:px-4 ${id === 'ranking' ? 'ranking-pane' : ''}`}>
              {id === 'summary' && <DailySummary {...{ active, enabled, suspended, simulatedAt, epoch, maximized }} />}
              {id === 'evolution' && <DelayEvolution {...{ active, enabled, suspended, simulatedAt, epoch, catalog, onRetryCatalog, filters }} onFilters={setFilters} />}
              {id === 'ranking' && <LineRankings {...{ active, enabled, suspended, simulatedAt, epoch, catalog }} onEvolution={(line) => {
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
