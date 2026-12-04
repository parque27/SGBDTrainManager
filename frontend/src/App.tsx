import { useMemo, useState } from 'react'
import { Info } from 'lucide-react'

import Header from './components/layout/Header'
import Sidebar from './components/layout/Sidebar'
import TrainMap from './components/map/TrainMap'
import DetailsPanel, { TrainControls } from './components/details/DetailsPanel'
import TrainDetails from './components/details/TrainDetails'
import StatsPanel from './components/charts/StatsPanel'
import { toTrainGeoJson } from './components/map/trainGeoJson'
import { useLiveSimulation } from './hooks/useLiveSimulation'
import { useRouteCatalog } from './hooks/useRouteCatalog'
import useTrainSelection from './hooks/useTrainSelection'
import { initialTrainFilters } from './types/filters'
import { filterTrainPositions } from './utils/trainFilters'
import type { TrainAvailability } from './hooks/useTrainSelection'
import type { TrainIdentity } from './utils/trainIdentity'

const connectionIssues = {
  backend: 'Servidor no disponible. Reintentant la connexió…',
  redis: 'Redis no disponible. Reintentant la connexió…',
  unavailable: 'El directe de la simulació no està disponible. Reintentant…',
  'rate-limit': 'Límit de peticions assolit. Reintentarem quan acabi l’espera…',
  stream: 'Connexió amb la simulació interrompuda. Reconnectant…',
}

const availabilityMessages: Record<Exclude<TrainAvailability, 'visible'>, string> = {
  updating: 'Actualitzant el snapshot de la simulació…',
  offline: 'El directe està desconnectat. Recuperarem la fitxa quan tornin les dades.',
  absent: 'El tren seleccionat no circula en aquest minut simulat.',
  hidden: 'El tren està ocult pels filtres del mapa.',
  'no-position': 'El tren no té una posició vàlida al mapa en aquest minut.',
}

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [filters, setFilters] = useState(initialTrainFilters)
  const { connection, issue, clock, positions, metadata, cycle, trailStarts } = useLiveSimulation()
  const { catalog, retry } = useRouteCatalog()
  const visiblePositions = useMemo(() => filterTrainPositions(positions, filters), [positions, filters])
  const trains = useMemo(() => toTrainGeoJson(visiblePositions), [visiblePositions])
  const selected = useTrainSelection({
    positions, visiblePositions, trains, cycle, trailStarts, connected: connection === 'connected',
  })
  const visibleCount = positions ? trains.features.length : null
  let emptyMessage = ''
  if (positions && visibleCount === 0) {
    if (positions.total === 0) emptyMessage = 'Cap tren en circulació en aquest minut simulat.'
    else if (positions.features.length > 0 && visiblePositions.length === 0) {
      emptyMessage = 'Cap tren coincideix amb els filtres.'
    } else {
      emptyMessage = 'Cap tren visible amb una posició vàlida.'
    }
  }
  const connectionLabel = {
    loading: 'Connectant amb la simulació…',
    connected: 'Simulació connectada',
    reconnecting: 'Simulació desconnectada',
  }[connection]

  function openTrain(identity: TrainIdentity, center: boolean) {
    if (selected.selectTrain(identity, center)) setDetailsOpen(true)
  }

  function closeDetails() {
    setDetailsOpen(false)
    selected.clearSelection()
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-app-bg text-app-text">

      <Header
        sidebarOpen={sidebarOpen}
        connected={connection === 'connected'}
        connectionLabel={connectionLabel}
        clock={clock}
        onToggleSidebar={() =>
          setSidebarOpen((open) => !open)
        }
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">

        <Sidebar
          open={sidebarOpen}
          trainSearch={{ positions, cycle, onSelect: (train) => openTrain(train, true) }}
          filters={filters}
          catalog={catalog}
          onChangeFilters={setFilters}
          onResetFilters={() => setFilters(initialTrainFilters)}
          onRetryCatalog={retry}
        />

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">

          {/* Mapa principal */}
          <div className="relative min-h-0 flex-1">

            <TrainMap
              trains={trains}
              trail={selected.trailGeoJson}
              selectedId={selected.coordinates ? selected.selection?.train_id ?? null : null}
              coordinates={selected.coordinates}
              following={selected.following}
              centerRequest={selected.centerRequest}
              onSelectTrain={(identity) => {
                if (trains.features.some(({ properties }) => properties.train_id === identity.train_id)) {
                  openTrain(identity, false)
                }
              }}
              onManualPan={selected.stopFollowing}
            />

            <div className="absolute left-4 top-4 z-10 max-w-64 rounded-lg border border-app-border bg-app-panel/95 px-3 py-2 shadow-lg">
              <p className="text-xs text-app-muted">
                Trens visibles
              </p>

              <p className="text-xl font-semibold">
                <output aria-label="Trens visibles" aria-live="off">{visibleCount ?? '—'}</output>
              </p>

              {positions && (
                <p className="text-xs text-app-muted">{positions.total} trens en circulació</p>
              )}
              {issue && <p role="status" className="mt-1 text-xs text-amber-300">{connectionIssues[issue]}</p>}
              {!issue && !positions && (
                <p className="mt-1 text-xs text-app-muted">
                  {connection === 'loading' ? 'Carregant la simulació…' : 'Actualitzant les posicions…'}
                </p>
              )}
              {emptyMessage && (
                <p className="mt-1 text-xs text-app-muted">{emptyMessage}</p>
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
                title={selected.selection ? 'Fitxa del tren' : 'Informació'}
                onClose={closeDetails}
              >
                {selected.selection && (
                  <>
                    {selected.train
                      ? <TrainDetails train={selected.train} />
                      : <p className="break-all text-sm font-medium">{selected.selection.train_id}</p>}
                    {selected.availability !== 'visible' && (
                      <p role="status" className="text-sm text-amber-300">{availabilityMessages[selected.availability]}</p>
                    )}
                    {selected.availability === 'hidden' && (
                      <button
                        type="button"
                        onClick={() => {
                          setFilters(initialTrainFilters)
                          selected.centerUnfilteredTrain()
                        }}
                        className="rounded-lg border border-app-border px-3 py-1.5 text-sm hover:bg-app-surface"
                      >
                        Restablir filtres i localitzar el tren
                      </button>
                    )}
                    {selected.detailError && (
                      <p role="status" className="text-xs text-amber-300">Fitxa del servidor · {selected.detailError}</p>
                    )}
                    <TrainControls
                      canLocate={selected.availability === 'visible'}
                      canShowTrail={selected.availability === 'visible'}
                      following={selected.following}
                      showTrail={selected.showTrail}
                      onCenter={selected.centerTrain}
                      onFollow={selected.setFollowing}
                      onShowTrail={selected.setShowTrail}
                    />
                    {selected.showTrail && selected.availability === 'visible' && !selected.trailHasLine && (
                      <p role="status" className={selected.trailError ? 'text-xs text-amber-300' : 'text-xs text-app-muted'}>
                        {selected.trailError ? `Estela · ${selected.trailError}`
                          : selected.trailPending ? 'Carregant l’estela…' : 'No hi ha prou punts d’estela verificats en aquest minut.'}
                      </p>
                    )}
                  </>
                )}
              </DetailsPanel>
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
