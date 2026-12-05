import { useId, useMemo, useState } from 'react'
import { ChevronRight, Route, Search } from 'lucide-react'
import { serviceLabels } from '../../types/filters'
import type { Selection } from '../../types/filters'
import { matchesLineSearch, normalizeLineSearch } from '../../utils/routeCatalog'
import type { CommercialLine, LineGroup, RouteCatalog } from '../../utils/routeCatalog'
import { isSelected, updateSelection } from '../../utils/trainFilters'
import SelectionActions from './SelectionActions'

interface LineFilterProps {
  catalog: RouteCatalog
  selection: Selection<string>
  onChange: (selection: Selection<string>) => void
  onRetry: () => void
}

interface LineGroupControlProps {
  group: LineGroup
  visible: CommercialLine[]
  searching: boolean
  selection: Selection<string>
  onToggle: (keys: string[], checked: boolean) => void
}

function LineGroupControl({ group, visible, searching, selection, onToggle }: LineGroupControlProps) {
  const [collapsed, setCollapsed] = useState(!searching)
  const optionsId = useId()

  const label = group.service ? serviceLabels[group.service] : 'Servei sense classificar'
  const selectedCount = group.lines.filter((line) => isSelected(selection, line.key)).length
  const allSelected = selectedCount === group.lines.length

  return (
    <div className="rounded-lg border border-app-border bg-app-surface/40">
      <div className="flex items-center gap-2 px-2">
        <input
          type="checkbox"
          aria-label={`Totes les línies del grup ${label}`}
          ref={(input) => { if (input) input.indeterminate = selectedCount > 0 && !allSelected }}
          checked={allSelected}
          onChange={(event) => onToggle(group.lines.map((line) => line.key), event.target.checked)}
          className="h-4 w-4 shrink-0 accent-app-accent"
        />
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-controls={optionsId}
          onClick={() => setCollapsed((previous) => !previous)}
          className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-sm hover:text-app-accent"
        >
          <span className="flex-1">{label}</span>
          <span className="rounded bg-app-bg px-1.5 py-0.5 text-xs tabular-nums text-app-muted">{selectedCount}/{group.lines.length}</span>
          <ChevronRight size={14} className={collapsed ? '' : 'rotate-90'} aria-hidden="true" />
        </button>
      </div>
      <ul id={optionsId} hidden={collapsed} className="border-t border-app-border px-2 py-1">
        {visible.map((line) => (
          <li key={line.key}>
            <label
              className="flex cursor-pointer items-center gap-2 py-1.5 text-sm text-app-muted"
              title={[...line.longNames].join('\n') || undefined}
            >
              <input
                type="checkbox"
                checked={isSelected(selection, line.key)}
                onChange={(event) => onToggle([line.key], event.target.checked)}
                className="h-4 w-4 shrink-0 accent-app-accent"
              />
              <span
                aria-hidden="true"
                className="h-3 w-3 shrink-0 rounded-sm border border-app-border"
                style={{ backgroundColor: line.color ?? undefined }}
              />
              <span>{line.name}{line.showOperator && ` · ${line.operator}`}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  )
}

function LineOptions({
  groups, selection, onChange,
}: Pick<LineFilterProps, 'selection' | 'onChange'> & { groups: LineGroup[] }) {
  const [search, setSearch] = useState('')
  const keys = useMemo(() => groups.flatMap((group) => group.lines.map((line) => line.key)), [groups])
  const query = normalizeLineSearch(search)
  const visibleGroups = useMemo(() => groups.map((group) => ({
    group,
    visible: query ? group.lines.filter((line) => matchesLineSearch(line, query)) : group.lines,
  })).filter(({ visible }) => visible.length > 0), [groups, query])
  const selectedCount = keys.filter((key) => isSelected(selection, key)).length

  if (!keys.length) return <p className="text-xs text-app-muted">El catàleg no conté línies seleccionables.</p>

  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 rounded-lg border border-app-control bg-app-bg px-3 py-2 focus-within:ring-1 focus-within:ring-app-accent">
        <Search size={16} className="shrink-0 text-app-muted" aria-hidden="true" />
        <input
          type="search"
          aria-label="Cerca línies"
          placeholder="Cerca línies…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="w-full bg-transparent text-sm outline-none placeholder:text-app-muted"
        />
      </label>
      <SelectionActions
        selection={selection}
        onChange={onChange}
        all="totes"
        subject="les línies"
      />
      <p className="text-xs text-app-muted">{selectedCount} de {keys.length} línies seleccionades</p>
      {visibleGroups.map(({ group, visible }) => (
        <LineGroupControl
          key={`${group.service}:${Boolean(query)}`}
          group={group}
          visible={visible}
          searching={Boolean(query)}
          selection={selection}
          onToggle={(values, checked) => onChange(updateSelection(selection, keys, values, checked))}
        />
      ))}
      {visibleGroups.length === 0 && (
        <p className="text-xs text-app-muted">Cap línia coincideix amb la cerca.</p>
      )}
    </div>
  )
}

export default function LineFilter({ catalog, selection, onChange, onRetry }: LineFilterProps) {
  return (
    <section aria-labelledby="line-filter-title">
      <h3 id="line-filter-title" className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <Route size={16} className="text-app-muted" aria-hidden="true" />
        Línies ferroviàries
      </h3>
      {catalog.status === 'ready' && (
        <LineOptions groups={catalog.groups} selection={selection} onChange={onChange} />
      )}
      {catalog.status === 'loading' && (
        <p role="status" className="text-xs text-app-muted">Carregant les línies…</p>
      )}
      {catalog.status === 'error' && (
        <div className="space-y-2 rounded-lg border border-app-border p-3 text-xs">
          <p role="status" className="text-app-warning">No s’ha pogut carregar el catàleg de línies.</p>
          <button type="button" onClick={onRetry} className="text-app-accent underline">
            Reintenta carregar les línies
          </button>
        </div>
      )}
    </section>
  )
}
