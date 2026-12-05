import { useMemo, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { History, Info, MapPin, TrainFront } from 'lucide-react'

import { networkRequestError } from './api/network'
import Header from './components/layout/Header'
import Sidebar from './components/layout/Sidebar'
import TrainMap from './components/map/TrainMap'
import DetailsPanel, { TrainControls } from './components/details/DetailsPanel'
import StationDetails from './components/details/StationDetails'
import TrainDetails from './components/details/TrainDetails'
import TrainReliability from './components/details/TrainReliability'
import TripDetails from './components/details/TripDetails'
import IncidentsPanel from './components/incidents/IncidentsPanel'
import StatsPanel from './components/charts/StatsPanel'
import { canKeepTrainMarkers, toTrainGeoJson } from './components/map/trainGeoJson'
import type { TrainPresentation } from './components/map/trainGeoJson'
import { useTheme } from './hooks/useTheme'
import { useIncidents } from './hooks/useIncidents'
import { useLiveSimulation } from './hooks/useLiveSimulation'
import { useRouteCatalog } from './hooks/useRouteCatalog'
import { useStationCatalog } from './hooks/useStationCatalog'
import useTrainSelection from './hooks/useTrainSelection'
import { initialTrainFilters } from './types/filters'
import { filterStations, matchesStationProvince, stationCoordinates } from './utils/stations'
import type { IncidentsTab } from './types/events'
import type { StationTab } from './types/network'
import { filterTrainPositions } from './utils/trainFilters'
import type { TrainAvailability } from './hooks/useTrainSelection'
import type { TrainIdentity } from './utils/trainIdentity'
import { formatTrainTime } from './utils/trainPresentation'

const availabilityMessages: Record<Exclude<TrainAvailability, 'visible'>, string> = {
  updating: 'Actualitzant el snapshot de la simulació…',
  offline: 'El directe està desconnectat. Recuperarem la fitxa quan tornin les dades.',
  absent: 'El tren seleccionat no circula en aquest minut simulat.',
  hidden: 'El tren està ocult pels filtres del mapa.',
  'no-position': 'El tren no té una posició vàlida al mapa en aquest minut.',
}

type WorkspacePanel = 'incidents' | 'stats'

interface StationSelection {
  id: string
  name: string | null
  tab: StationTab
  center: boolean
  revision: number
}

export default function App() {
  const { preference, theme, changePreference } = useTheme()
  const [sidebarOpen, setSidebarOpen] = useState(() => window.matchMedia('(min-width: 768px)').matches)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [layers, setLayers] = useState({ tracks: false, stations: false, incidents: false })
  const [incidentsExpanded, setIncidentsExpanded] = useState(true)
  const [statsExpanded, setStatsExpanded] = useState(false)
  const [statsRequested, setStatsRequested] = useState(false)
  const [maximized, setMaximized] = useState<WorkspacePanel | null>(null)
  const covered = maximized !== null
  const [incidentsTab, setIncidentsTab] = useState<IncidentsTab>('active')
  const [stationSelection, setStationSelection] = useState<StationSelection | null>(null)
  const [tripSelection, setTripSelection] = useState<string | null>(null)
  const [manualStationCenter, setManualStationCenter] = useState<{ coordinates: [number, number] } | null>(null)
  const [catalogRequested, setCatalogRequested] = useState(false)
  const [catalogAttempt, setCatalogAttempt] = useState(0)
  const [filters, setFilters] = useState(initialTrainFilters)
  const [presented, setPresented] = useState<TrainPresentation | null>(null)
  const { connection, issue, clock, positions, presentationSnapshot, presentationEpoch, metadata, cycle, trailStarts } = useLiveSimulation()
  const { catalog, retry } = useRouteCatalog()
  const connected = connection === 'connected'
  const showIncidents = incidentsExpanded || maximized === 'incidents'
  const incidents = useIncidents(layers.incidents, incidentsTab === 'detected',
    connected ? clock?.simulated_at ?? null : null, cycle, maximized === 'stats' || !showIncidents)
  const incidentStations = incidents.active.data?.incidents.some(({ station_id }) => Boolean(station_id))
  const stations = useStationCatalog(catalogRequested || Boolean(incidentStations), catalogAttempt)
  const station = stationSelection ? stations.byId.get(stationSelection.id) : undefined
  const stationPosition = useMemo(() => stationCoordinates(station?.geometry ?? null), [station])
  const visibleStations = useMemo(() => filterStations(stations.catalog, filters.province), [stations.catalog, filters.province])
  const automaticStationCenter = useMemo(() => stationSelection?.center && stationPosition
    ? { coordinates: stationPosition } : null, [stationSelection, stationPosition])
  const stationHidden = station && stationPosition
    && (!layers.stations || !matchesStationProvince(station.properties.province, filters.province))
  const visiblePositions = useMemo(() => filterTrainPositions(presentationSnapshot, filters), [presentationSnapshot, filters])
  const trains = useMemo(() => toTrainGeoJson(visiblePositions), [visiblePositions])
  const presentation = useMemo<TrainPresentation>(() => ({
    snapshot: presentationSnapshot, epoch: presentationEpoch, filters, trains,
  }), [presentationSnapshot, presentationEpoch, filters, trains])
  const selected = useTrainSelection({
    positions, visiblePositions, trains, cycle, trailStarts, connected,
  })
  const mapPending = presentation !== presented
  const visibleCount = positions && presentationSnapshot === positions && !mapPending ? trains.features.length : null
  const mapMinute = presented === presentation || canKeepTrainMarkers(presented, presentation)
    ? presented?.snapshot?.simulated_at : undefined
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

  function restorePanel() {
    if (!maximized) return
    document.getElementById(`${maximized}-size`)?.focus()
    setMaximized(null)
  }

  function onWorkspaceKey(event: KeyboardEvent) {
    if (!maximized || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
    if (event.target instanceof Element && event.target.closest('select, input[type="search"], [role="combobox"]')) return
    event.preventDefault()
    restorePanel()
  }

  function openTrain(identity: TrainIdentity, center: boolean, pendingMarker = false) {
    if (!selected.selectTrain(identity, center, pendingMarker)) return
    setTripSelection(null)
    setStationSelection(null)
    setManualStationCenter(null)
    setDetailsOpen(true)
    if (maximized) restorePanel()
  }

  function openStation(id: string, name: string | null, tab: StationTab, center: boolean) {
    selected.clearSelection()
    setTripSelection(null)
    setManualStationCenter(null)
    setStationSelection((previous) => ({ id, name, tab, center, revision: (previous?.revision ?? 0) + 1 }))
    setCatalogRequested(true)
    setDetailsOpen(true)
    if (maximized) restorePanel()
  }

  function openTrip(tripId: string) {
    selected.clearSelection()
    setStationSelection(null)
    setManualStationCenter(null)
    setTripSelection(tripId)
    setDetailsOpen(true)
    if (maximized) restorePanel()
  }

  function toggleLayer(layer: keyof typeof layers, visible: boolean) {
    if (layer === 'stations' && visible) setCatalogRequested(true)
    if (layer === 'incidents' && visible) setIncidentsExpanded(true)
    setLayers((previous) => ({ ...previous, [layer]: visible }))
  }

  function revealStation() {
    toggleLayer('stations', true)
    if (station && !matchesStationProvince(station.properties.province, filters.province)) {
      setFilters((previous) => ({ ...previous, province: null }))
    }
  }

  function retryStations() {
    setCatalogAttempt((previous) => previous + 1)
  }

  function closeDetails() {
    setDetailsOpen(false)
    setTripSelection(null)
    setStationSelection(null)
    setManualStationCenter(null)
    selected.clearSelection()
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-app-bg text-app-text" onKeyDown={onWorkspaceKey}>

      <Header
        sidebarOpen={sidebarOpen}
        connected={connected}
        connectionLabel={connectionLabel}
        clock={clock}
        preference={preference}
        changePreference={changePreference}
        sidebarCovered={covered}
        onToggleSidebar={() =>
          setSidebarOpen((open) => !open)
        }
      />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">

        <Sidebar
          open={sidebarOpen}
          covered={covered}
          trainSearch={{
            positions, cycle, selection: selected.selection?.cycle === cycle ? selected.selection : null,
            onSelect: (train) => openTrain(train, true),
            onSelectStation: (suggestion, tab) => openStation(suggestion.station_id, suggestion.name, tab, true),
          }}
          layers={layers}
          onToggleLayer={toggleLayer}
          filters={filters}
          catalog={catalog}
          onChangeFilters={setFilters}
          onResetFilters={() => setFilters(initialTrainFilters)}
          onRetryCatalog={retry}
        />

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">

          {/* Mapa principal */}
          <div className="relative min-h-0 flex-1" data-details={detailsOpen} inert={covered}>

            <TrainMap
              theme={theme}
              covered={covered}
              presentation={presentation}
              onPresented={setPresented}
              trail={selected.trailGeoJson}
              selectedId={selected.coordinates ? selected.selection?.train_id ?? null : null}
              coordinates={selected.coordinates}
              following={selected.following}
              centerRequest={selected.centerRequest}
              onSelectTrain={(identity) => openTrain(identity, false, true)}
              onManualPan={selected.stopFollowing}
              tracksVisible={layers.tracks}
              stationsVisible={layers.stations}
              stations={visibleStations}
              selectedStationId={stationSelection?.id ?? null}
              stationCenter={manualStationCenter ?? automaticStationCenter}
              onSelectStation={(id) => {
                const feature = stations.byId.get(id)
                if (feature) openStation(id, feature.properties.name, 'departures', false)
              }}
            />

            <div className="map-card absolute left-3 top-3 z-10 w-51 max-w-[calc(100%-5rem)] px-3 py-2.5">
              <p className="flex items-center gap-1.5 text-xs font-medium text-app-muted">
                <TrainFront size={15} className="shrink-0 text-app-accent" aria-hidden="true" />
                Trens segons els filtres
              </p>
              <p className="flex items-baseline gap-2 leading-none">
                <output aria-label="Trens segons els filtres" aria-live="off" className="mt-1 text-[1.85rem] font-semibold tabular-nums">{visibleCount ?? '—'}</output>
                <span className="text-[11px] text-app-muted tabular-nums">{positions ? `${positions.total} en circulació` : ''}</span>
              </p>
              <div className="mt-1 min-h-8 border-t border-app-border pt-1 text-[11px] leading-3.5 text-app-muted">
                <p>{!issue && (!positions || mapPending) ? (
                  connection === 'loading' ? 'Carregant la simulació…'
                    : positions ? 'Actualitzant el mapa…' : 'Actualitzant les posicions…'
                ) : mapMinute ? (issue ? 'Últimes posicions confirmades' : 'Posicions confirmades') : 'Posicions pendents'}</p>
                {mapMinute && <p className="tabular-nums">
                  Minut · <time dateTime={mapMinute}>{formatTrainTime(mapMinute)}</time>
                </p>}
              </div>
              {issue && <p role="status" className="mt-1 text-xs text-app-warning">{issue}</p>}
              {layers.stations && !stations.loaded && (
                <div className="mt-1 text-xs">
                  <p role="status" className={stations.error ? 'text-app-warning' : 'text-app-muted'}>
                    {stations.error ? `Estacions · ${networkRequestError(stations.error)}` : 'Carregant les estacions…'}
                  </p>
                  {Boolean(stations.error) && !stations.retryAt && (
                    <button type="button" className="underline" onClick={retryStations}>Reintentar la càrrega d’estacions</button>
                  )}
                </div>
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
                className="icon-control map-control absolute right-2.5 top-41 z-10"
              >
                <Info size={18} aria-hidden="true" />
              </button>
            )}

            {detailsOpen && (
              <DetailsPanel
                title={tripSelection ? 'Fitxa del viatge històric' : stationSelection ? 'Fitxa de l’estació'
                  : selected.selection ? 'Fitxa del tren' : 'Informació'}
                icon={tripSelection ? History : stationSelection ? MapPin : selected.selection ? TrainFront : Info}
                onClose={closeDetails}
              >
                {tripSelection && <TripDetails key={tripSelection} tripId={tripSelection} stations={stations.byId} />}
                {stationSelection && (station ? (
                  <StationDetails
                    key={stationSelection.revision}
                    station={station.properties}
                    coordinates={stationPosition}
                    initialTab={stationSelection.tab}
                    hidden={Boolean(stationHidden)}
                    connected={connected}
                    minute={clock?.simulated_at ?? null}
                    cycle={cycle}
                    positions={positions}
                    onCenter={() => { if (stationPosition) setManualStationCenter({ coordinates: stationPosition }) }}
                    onReveal={revealStation}
                    onSelectTrain={(train) => openTrain(train, true)}
                  />
                ) : (
                  <>
                    <p className="font-semibold">{stationSelection.name ?? stationSelection.id}</p>
                    <p role="status" className="text-sm text-app-muted">
                      {stations.loaded ? 'No s’ha trobat l’estació al catàleg.'
                        : stations.error ? networkRequestError(stations.error) : 'Carregant el catàleg d’estacions…'}
                    </p>
                    {Boolean(stations.error) && !stations.retryAt && (
                      <button type="button" className="text-sm underline" onClick={retryStations}>Reintentar la càrrega d’estacions</button>
                    )}
                  </>
                ))}
                {selected.selection && (
                  <>
                    {selected.train
                      ? <TrainDetails train={selected.train} />
                      : <p className="break-all text-sm font-medium">{selected.selection.train_id}</p>}
                    {selected.availability !== 'visible' && (
                      <p role="status" className="text-sm text-app-warning">{availabilityMessages[selected.availability]}</p>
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
                      <p role="status" className="text-xs text-app-warning">Fitxa del servidor · {selected.detailError}</p>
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
                      <p role="status" className={selected.trailError ? 'text-xs text-app-warning' : 'text-xs text-app-muted'}>
                        {selected.trailError ? `Estela · ${selected.trailError}`
                          : selected.trailPending ? 'Carregant l’estela…' : 'No hi ha prou punts d’estela verificats en aquest minut.'}
                      </p>
                    )}
                    <TrainReliability
                      trainNumber={selected.commercialNumber}
                      clock={connected ? clock : null}
                      dataWindow={metadata?.data_window}
                    />
                  </>
                )}
              </DetailsPanel>
            )}
          </div>

          <div inert={covered} className="credits flex flex-wrap gap-x-3 gap-y-1 border-t border-app-border bg-app-panel px-3 py-1.5 text-[11px] text-app-muted">
            <p>Simulació de dades enregistrades. Trànsit històric.</p>
            {metadata?.credits.map((credit) => (
              <a key={credit.source} href={credit.url} className="underline hover:text-app-text">
                {credit.text} · {credit.licence}
              </a>
            ))}
          </div>

          <div className="flex max-h-[55dvh] shrink-0 flex-col">
            {layers.incidents && (
              <IncidentsPanel
                {...incidents}
                connected={connected}
                expanded={showIncidents}
                maximized={maximized === 'incidents'}
                covered={maximized === 'stats'}
                onToggleMaximized={() => maximized === 'incidents' ? restorePanel() : setMaximized('incidents')}
                onToggleExpanded={() => setIncidentsExpanded((expanded) => !expanded)}
                tab={incidentsTab}
                onTab={setIncidentsTab}
                routes={catalog.status === 'ready' ? catalog.routes : []}
                positions={positions}
                stations={stations.byId}
                stationsLoaded={stations.loaded}
                stationsFailed={Boolean(stations.error)}
                onTrain={(identity) => openTrain(identity, true)}
                onTrip={openTrip}
                onStation={(feature, center) => openStation(feature.properties.station_id, feature.properties.name, 'departures', center)}
              />
            )}
            <StatsPanel
              alongsideIncidents={layers.incidents && incidentsExpanded}
              requested={statsRequested}
              expanded={statsExpanded || maximized === 'stats'}
              maximized={maximized === 'stats'}
              covered={maximized === 'incidents'}
              onToggleExpanded={() => {
                setStatsRequested(true)
                setStatsExpanded((expanded) => !expanded)
              }}
              onToggleMaximized={() => {
                if (maximized === 'stats') restorePanel()
                else {
                  setStatsRequested(true)
                  setMaximized('stats')
                }
              }}
              simulatedAt={connected ? clock?.simulated_at ?? null : null}
              epoch={presentationEpoch}
              catalog={catalog}
              onRetryCatalog={retry}
            />
          </div>
        </main>
      </div>
    </div>
  )
}
