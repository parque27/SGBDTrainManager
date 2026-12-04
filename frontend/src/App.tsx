import { useMemo, useState } from 'react'
import { Info } from 'lucide-react'

import Header from './components/layout/Header'
import Sidebar from './components/layout/Sidebar'
import TrainMap from './components/map/TrainMap'
import DetailsPanel from './components/details/DetailsPanel'
import StatsPanel from './components/charts/StatsPanel'
import { toTrainGeoJson } from './components/map/trainGeoJson'
import { useLiveSimulation } from './hooks/useLiveSimulation'

const connectionIssues = {
  backend: 'Servidor no disponible. Reintentant la connexió…',
  redis: 'Redis no disponible. Reintentant la connexió…',
  unavailable: 'El directe de la simulació no està disponible. Reintentant…',
  'rate-limit': 'Límit de peticions assolit. Reintentarem quan acabi l’espera…',
  stream: 'Connexió amb la simulació interrompuda. Reconnectant…',
}

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const { connection, issue, clock, positions, metadata } = useLiveSimulation()
  const trains = useMemo(() => toTrainGeoJson(positions), [positions])
  const visibleCount = positions && (positions.count === trains.features.length
    ? positions.count : trains.features.length)
  const connectionLabel = {
    loading: 'Connectant amb la simulació…',
    connected: 'Simulació connectada',
    reconnecting: 'Simulació desconnectada',
  }[connection]

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-app-bg text-app-text">

      <Header
        connected={connection === 'connected'}
        connectionLabel={connectionLabel}
        clock={clock}
        onToggleSidebar={() =>
          setSidebarOpen((open) => !open)
        }
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">

        {sidebarOpen && <Sidebar />}

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">

          {/* Mapa principal */}
          <div className="relative min-h-0 flex-1">

            <TrainMap trains={trains} />

            <div className="absolute left-4 top-4 z-10 max-w-64 rounded-lg border border-app-border bg-app-panel/95 px-3 py-2 shadow-lg">
              <p className="text-xs text-app-muted">
                Trens visibles
              </p>

              <p className="text-xl font-semibold">
                <output aria-label="Trens visibles" aria-live="off">{visibleCount ?? '—'}</output>
              </p>

              {positions && visibleCount !== positions.total && (
                <p className="text-xs text-app-muted">{positions.total} trens en circulació</p>
              )}
              {issue && <p role="status" className="mt-1 text-xs text-amber-300">{connectionIssues[issue]}</p>}
              {!issue && !positions && (
                <p className="mt-1 text-xs text-app-muted">
                  {connection === 'loading' ? 'Carregant la simulació…' : 'Actualitzant les posicions…'}
                </p>
              )}
              {positions && visibleCount === 0 && (
                <p className="mt-1 text-xs text-app-muted">Cap tren visible en aquest minut simulat.</p>
              )}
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

          <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-app-border bg-app-panel px-4 py-2 text-xs text-app-muted">
            <p>Simulació de dades enregistrades. Trànsit històric.</p>
            {metadata?.credits.map((credit) => (
              <a key={credit.source} href={credit.url} className="underline hover:text-app-text">
                {credit.text} · {credit.licence}
              </a>
            ))}
          </div>

          <StatsPanel />
        </main>
      </div>
    </div>
  )
}
