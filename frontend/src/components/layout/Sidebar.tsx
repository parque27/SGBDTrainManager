import {
  SlidersHorizontal,
  ChevronDown,
  Route,
  TrainFront,
  Search,
  X,
  Layers,
  RotateCcw,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { provinceLabels } from '../../types/filters'
import type { TrainFilters } from '../../types/filters'
import type { RouteCatalog } from '../../utils/routeCatalog'
import LineFilter from '../filters/LineFilter'
import ProvinceFilter from '../filters/ProvinceFilter'
import ServiceFilter from '../filters/ServiceFilter'
import TrainSearchForm from '../search/TrainSearchForm'
import type { TrainSearchProps } from '../search/TrainSearchForm'

interface SidebarProps {
  open: boolean
  drawer: boolean
  onClose: () => void
  covered: boolean
  trainSearch: TrainSearchProps
  layers: { tracks: boolean; stations: boolean; incidents: boolean }
  onToggleLayer: (layer: keyof SidebarProps['layers'], visible: boolean) => void
  filters: TrainFilters
  catalog: RouteCatalog
  onChangeFilters: (filters: TrainFilters) => void
  onResetFilters: () => void
  onRetryCatalog: () => void
}

function FilterSection({ title, icon: Icon, summary, initiallyOpen = false, children }: {
  title: string
  icon: typeof Search
  summary?: string
  initiallyOpen?: boolean
  children: ReactNode
}) {
  return (
    <details open={initiallyOpen} className="group/section border-b border-app-border last:border-b-0">
      <summary className="filter-disclosure flex list-none items-center gap-2 rounded-md px-1 py-2 text-sm font-semibold">
        <Icon size={16} aria-hidden="true" className="shrink-0 text-app-muted" />
        <span className="min-w-0 flex-1">
          {title}
          {summary && <span className="block text-xs font-normal text-app-muted group-open/section:hidden">{summary}</span>}
        </span>
        <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-app-muted group-open/section:rotate-180" />
      </summary>
      <div className="space-y-3 pb-3 pt-1">{children}</div>
    </details>
  )
}

export default function Sidebar({
  open, drawer, onClose, covered, trainSearch, layers, onToggleLayer, filters, catalog, onChangeFilters, onResetFilters, onRetryCatalog,
}: SidebarProps) {
  const filtersActive = filters.province !== null || filters.services !== null || filters.lines !== null
  const serviceSummary = [
    filters.services !== null && `${filters.services.size} serveis`,
    filters.province !== null && provinceLabels[filters.province],
  ].filter(Boolean).join(' · ')
  const activeLayers = Object.values(layers).filter(Boolean).length

  return (
    <>
      {drawer && <div aria-hidden="true" className="fixed inset-0 z-60 bg-black/55" onClick={onClose} />}
      <aside
        id="dashboard-filters"
        role={drawer ? 'dialog' : undefined}
        aria-modal={drawer || undefined}
        aria-labelledby="filters-title"
        inert={covered || !open}
        hidden={!open}
        data-drawer={drawer}
        className="dashboard-filters absolute inset-y-0 left-0 z-40 w-70 max-w-[calc(100%-2rem)] shrink-0 flex-col border-r border-app-border bg-app-panel shadow-lg xl:static xl:shadow-none"
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-app-border px-3 py-2">
          <SlidersHorizontal size={18} aria-hidden="true" className="shrink-0 text-app-accent" />
          <h2 id="filters-title" className="font-semibold">Cerca i filtres</h2>
          {drawer && <button id="filters-close" type="button" onClick={onClose} aria-label="Tancar cerca i filtres"
            className="icon-control touch-target ml-auto"><X size={18} aria-hidden="true" /></button>}
        </div>

        <div className="shrink-0 px-3 pt-2">
          <button type="button" onClick={onResetFilters} disabled={!filtersActive}
            className="touch-target flex w-full items-center justify-center gap-2 rounded-lg border border-app-border px-3 py-1.5 text-xs font-semibold not-disabled:hover:bg-app-surface disabled:opacity-60">
            <RotateCcw size={14} aria-hidden="true" /> Restablir filtres
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2">
          <FilterSection title="El meu tren" icon={Search} initiallyOpen>
            <TrainSearchForm {...trainSearch} />
          </FilterSection>

          <FilterSection title="Serveis i província" icon={TrainFront} summary={serviceSummary}>
            <ServiceFilter selection={filters.services} onChange={(services) => onChangeFilters({ ...filters, services })} />
            <ProvinceFilter province={filters.province} onChange={(province) => onChangeFilters({ ...filters, province })} />
          </FilterSection>

          <FilterSection title="Línies ferroviàries" icon={Route}
            summary={filters.lines !== null ? `${filters.lines.size} línies seleccionades` : undefined}>
            <LineFilter catalog={catalog} selection={filters.lines}
              onChange={(lines) => onChangeFilters({ ...filters, lines })} onRetry={onRetryCatalog} />
          </FilterSection>

          <FilterSection title="Capes del mapa" icon={Layers} initiallyOpen
            summary={activeLayers ? `${activeLayers} capes actives` : undefined}>
            {([
              ['tracks', 'Vies ferroviàries'],
              ['stations', 'Estacions'],
              ['incidents', 'Incidències'],
            ] as const).map(([layer, label]) => (
              <label key={layer} className="touch-target flex cursor-pointer items-center justify-between text-sm text-app-muted">
                {label}
                <input type="checkbox" checked={layers[layer]}
                  onChange={(event) => onToggleLayer(layer, event.target.checked)} className="h-4 w-4 accent-app-accent" />
              </label>
            ))}
          </FilterSection>
        </div>
      </aside>
    </>
  )
}
