import {
  SlidersHorizontal,
  Layers,
  RotateCcw,
} from 'lucide-react'
import type { TrainFilters } from '../../types/filters'
import type { RouteCatalog } from '../../utils/routeCatalog'
import LineFilter from '../filters/LineFilter'
import ProvinceFilter from '../filters/ProvinceFilter'
import ServiceFilter from '../filters/ServiceFilter'
import TrainSearchForm from '../search/TrainSearchForm'
import type { TrainSearchProps } from '../search/TrainSearchForm'

interface SidebarProps {
  open: boolean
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

export default function Sidebar({
  open, covered, trainSearch, layers, onToggleLayer, filters, catalog, onChangeFilters, onResetFilters, onRetryCatalog,
}: SidebarProps) {
  const filtersActive = filters.province !== null || filters.services !== null || filters.lines !== null
  return (
    <aside
      id="dashboard-filters"
      inert={covered}
      className={`${open ? 'flex' : 'hidden'} absolute inset-y-0 left-0 z-30 w-70 max-w-[85%] shrink-0 flex-col overflow-y-auto border-r border-app-border bg-app-panel shadow-lg md:static md:shadow-none`}
    >

      <div className="flex items-center gap-2 border-b border-app-border px-3 py-3">
        <SlidersHorizontal
          size={18}
          className="text-app-accent"
        />
        <h2 className="font-semibold">
          Cerca i filtres
        </h2>
        {filtersActive && <span className="ml-auto rounded-full bg-app-accent/10 px-2 py-0.5 text-[11px] font-medium text-app-accent">Filtres actius</span>}
      </div>

      <div className="space-y-4 p-3">

        <TrainSearchForm {...trainSearch} />

        <ServiceFilter
          selection={filters.services}
          onChange={(services) => onChangeFilters({ ...filters, services })}
        />

        <ProvinceFilter
          province={filters.province}
          onChange={(province) => onChangeFilters({ ...filters, province })}
        />

        <LineFilter
          catalog={catalog}
          selection={filters.lines}
          onChange={(lines) => onChangeFilters({ ...filters, lines })}
          onRetry={onRetryCatalog}
        />

        {/* CU07 i CU09 - Capes */}
        <section className="border-t border-app-border pt-3">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <Layers size={16} className="text-app-muted" />
            Capes del mapa
          </h3>

          <div className="space-y-3">
            {([
              ['tracks', 'Vies ferroviàries'],
              ['stations', 'Estacions'],
              ['incidents', 'Incidències'],
            ] as const).map(([layer, label]) => (
              <label key={layer} className="flex items-center justify-between text-sm text-app-muted">
                {label}
                <input
                  type="checkbox"
                  checked={layers[layer]}
                  onChange={(event) => onToggleLayer(layer, event.target.checked)}
                  className="h-4 w-4 accent-app-accent"
                />
              </label>
            ))}
          </div>
        </section>
      </div>

      <div className="mt-auto border-t border-app-border p-3">
        <button type="button" onClick={onResetFilters} disabled={!filtersActive}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-app-border px-3 py-2 text-xs font-semibold not-disabled:hover:bg-app-surface disabled:opacity-60">
          <RotateCcw size={14} aria-hidden="true" /> Restablir filtres
        </button>
      </div>
    </aside>
  )
}
