import { useState } from 'react'
import { Info } from 'lucide-react'

import Header from './components/layout/Header'
import Sidebar from './components/layout/Sidebar'
import TrainMap from './components/map/TrainMap'
import DetailsPanel from './components/details/DetailsPanel'
import StatsPanel from './components/charts/StatsPanel'

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [detailsOpen, setDetailsOpen] = useState(false)

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-app-bg text-app-text">

      <Header
        onToggleSidebar={() =>
          setSidebarOpen((open) => !open)
        }
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">

        {sidebarOpen && <Sidebar />}

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">

          {/* Mapa principal */}
          <div className="relative min-h-0 flex-1">

            <TrainMap />

            <div className="absolute left-4 top-4 z-10 rounded-lg border border-app-border bg-app-panel/95 px-3 py-2 shadow-lg">
              <p className="text-xs text-app-muted">
                Trens visibles
              </p>

              <p className="text-xl font-semibold">
                —
              </p>
            </div>

            {/* Panell contextual */}
            {!detailsOpen && (
              <button
                type="button"
                onClick={() => setDetailsOpen(true)}
                aria-label="Mostrar informació"
                title="Mostrar informació"
                className="absolute right-2.5 top-40 z-10 flex h-9 w-9 items-center justify-center rounded-md border border-app-border bg-app-panel shadow-lg hover:bg-app-surface"
              >
                <Info size={18} />
              </button>
            )}

            {detailsOpen && (
              <DetailsPanel
                onClose={() => setDetailsOpen(false)}
              />
            )}
          </div>

          <StatsPanel />
        </main>
      </div>
    </div>
  )
}