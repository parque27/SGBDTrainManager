import {
  SlidersHorizontal,
  Layers,
  Construction,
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
  trainSearch: TrainSearchProps
  layers: { tracks: boolean; stations: boolean }
  onToggleLayer: (layer: 'tracks' | 'stations', visible: boolean) => void
  filters: TrainFilters
  catalog: RouteCatalog
  onChangeFilters: (filters: TrainFilters) => void
  onResetFilters: () => void
  onRetryCatalog: () => void
}

export default function Sidebar({
  open, trainSearch, layers, onToggleLayer, filters, catalog, onChangeFilters, onResetFilters, onRetryCatalog,
}: SidebarProps) {
  return (
    <aside
      id="dashboard-filters"
      className={`${open ? 'flex' : 'hidden'} w-72 shrink-0 flex-col overflow-y-auto border-r border-app-border bg-app-panel`}
    >

      <div className="flex items-center gap-2 border-b border-app-border px-4 py-4">
        <SlidersHorizontal
          size={18}
          className="text-app-accent"
        />
        <h2 className="font-semibold">
          Cerca i filtres
        </h2>
      </div>

      <div className="space-y-6 p-4">

        <TrainSearchForm {...trainSearch} />

        <button
          type="button"
          onClick={onResetFilters}
          className="w-full rounded-lg border border-app-border px-3 py-2 text-sm text-app-text hover:bg-app-surface"
        >
          Restablir filtres
        </button>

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
        <section>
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
                  checked={layer !== 'incidents' && layers[layer]}
                  disabled={layer === 'incidents'}
                  onChange={(event) => {
                    if (layer !== 'incidents') onToggleLayer(layer, event.target.checked)
                  }}
                  className="h-4 w-4 accent-sky-500"
                />
              </label>
            ))}
          </div>
        </section>
      </div>

      <div className="mt-auto border-t border-app-border p-4">
        <div className="flex items-center gap-2 text-xs text-app-muted">
          <Construction size={14} />
          En desenvolupament
        </div>
      </div>
    </aside>
  )
}
