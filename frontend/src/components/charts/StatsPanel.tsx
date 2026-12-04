import { useState } from 'react'
import {
  ChartNoAxesCombined,
  ChevronUp,
  ChevronDown,
} from 'lucide-react'

export default function StatsPanel() {
  const [expanded, setExpanded] = useState(false)

  return (
    <section className="shrink-0 border-t border-app-border bg-app-panel">

      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between px-4 py-3 hover:bg-app-surface"
      >
        <div className="flex items-center gap-3">
          <ChartNoAxesCombined
            size={18}
            className="text-app-accent"
          />

          <h2 className="text-sm font-semibold">
            Estadístiques i evolució dels retards
          </h2>
        </div>

        {expanded ? (
          <ChevronDown size={18} />
        ) : (
          <ChevronUp size={18} />
        )}
      </button>

      {expanded && (
        <div className="flex h-52 items-center justify-center border-t border-app-border">

          <div className="text-center text-app-muted">
            <ChartNoAxesCombined
              size={36}
              className="mx-auto mb-3"
            />

            <p className="text-sm">
              Dades estadístiques no disponibles
            </p>

            <p className="mt-1 text-xs">
              Pendents de connectar amb el servidor
            </p>
          </div>
        </div>
      )}
    </section>
  )
}