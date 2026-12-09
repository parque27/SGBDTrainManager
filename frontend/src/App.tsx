import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { History, Info, MapPin, TrainFront } from 'lucide-react'

import { networkRequestError } from './api/network'
import Header from './components/layout/Header'
import Sidebar from './components/layout/Sidebar'
import TrainMap from './components/map/TrainMap'
import DetailsPanel, { TrainControls } from './components/details/DetailsPanel'
import StationDetails from './components/details/StationDetails'
import TrainDetails, { LastTrainObservation } from './components/details/TrainDetails'
import TrainReliability from './components/details/TrainReliability'
import TripDetails from './components/details/TripDetails'
import IncidentsPanel from './components/incidents/IncidentsPanel'
import StatsPanel from './components/charts/StatsPanel'
import { canKeepTrainMarkers, renderedTrainCount, toTrainGeoJson } from './components/map/trainGeoJson'
import type { TrainPresentation } from './components/map/trainGeoJson'
import { useDashboardLayout } from './hooks/useDashboardLayout'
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
  absent: 'No hi ha cap observació d’aquest viatge en aquest minut simulat.',
  'other-trip': 'El mateix identificador de tren apareix en un altre viatge. No hi ha cap observació del viatge seleccionat.',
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
  const layout = useDashboardLayout()
  const desktop = layout === 'desktop'
  const mobile = layout === 'mobile'
  const [desktopFilters, setDesktopFilters] = useState(true)
  const [drawerRequested, setDrawerRequested] = useState(false)
  if (desktop && drawerRequested) setDrawerRequested(false)
  const drawerOpen = !desktop && drawerRequested
  const sidebarOpen = desktop ? desktopFilters : drawerOpen
  const focusAfterRender = useRef<string | null>(null)
  const previousLayout = useRef(layout)
  const drawerWasOpen = useRef(false)
  const [creditsOpen, setCreditsOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [mobileDockBeforeDetails, setMobileDockBeforeDetails] = useState<{
    incidents: boolean
    stats: boolean
    preferred: WorkspacePanel
  } | null>(null)
  const [mobileDockOverride, setMobileDockOverride] = useState(false)
  const [detailsExpanded, setDetailsExpanded] = useState(false)
  const [layers, setLayers] = useState({ tracks: false, stations: false, incidents: false })
  const [incidentsExpanded, setIncidentsExpanded] = useState(true)
  const [statsExpanded, setStatsExpanded] = useState(false)
  const [preferredPanel, setPreferredPanel] = useState<WorkspacePanel>('incidents')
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
  const showStats = statsExpanded || maximized === 'stats'
  // Visual arbitration leaves query eligibility and desktop expansion preferences intact.
  const shareDock = !desktop && layers.incidents && incidentsExpanded && statsExpanded
  const detailsCoverDock = mobile && detailsOpen && !mobileDockOverride && maximized === null
  const visibleIncidents = showIncidents && (!shareDock || covered || preferredPanel === 'incidents') && !detailsCoverDock
  const visibleStats = showStats && (!shareDock || covered || preferredPanel === 'stats') && !detailsCoverDock
  const incidents = useIncidents(layers.incidents, incidentsTab === 'detected',
    connected ? clock?.simulated_at ?? null : null, cycle, maximized === 'stats' || !showIncidents, presentationEpoch)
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
    snapshot: presentationSnapshot, epoch: presentationEpoch, filters, trains, matchedCount: visiblePositions.length,
  }), [presentationSnapshot, presentationEpoch, filters, trains, visiblePositions])
  if (presented && (presented.filters !== filters || presented.epoch !== presentationEpoch)) setPresented(null)
  const rendered = presentation === presented || canKeepTrainMarkers(presented, presentation) ? presented : null
  const selected = useTrainSelection({
    positions, presentation, rendered, visiblePositions, cycle, trailStarts, connected,
  })
  const count = renderedTrainCount(presented, presentation)
  const mapPending = presentation !== presented
  let emptyMessage = ''
  if (count?.count === 0) {
    if (count.total === 0) emptyMessage = 'Cap tren en circulació en aquest minut simulat.'
    else if (count.filteredOut) emptyMessage = 'Cap tren coincideix amb els filtres.'
    else emptyMessage = 'Cap tren visible amb una posició vàlida.'
  }
  const connectionLabel = {
    loading: { full: 'Connectant amb la simulació…', compact: 'Connectant…' },
    connected: { full: 'Simulació connectada', compact: 'Connectada' },
    reconnecting: { full: 'Simulació desconnectada', compact: 'Sense senyal' },
  }[connection]

  useLayoutEffect(() => {
    const active = document.activeElement
    if (previousLayout.current !== layout) {
      previousLayout.current = layout
      if (desktop && drawerWasOpen.current) {
        if (!desktopFilters || !active?.closest('#dashboard-filters')) focusAfterRender.current ??= 'filters-toggle'
      }
      if (!sidebarOpen && active?.closest('#dashboard-filters')) focusAfterRender.current ??= 'filters-toggle'
      for (const [id, visible] of [['incidents', visibleIncidents], ['stats', visibleStats]] as const) {
        if (!visible && active?.closest(`#${id}-content`)) focusAfterRender.current ??= `${id}-toggle`
      }
      if (!mobile && active?.id === 'details-size') focusAfterRender.current ??= 'details-title'
    }
    drawerWasOpen.current = drawerOpen
    const next = focusAfterRender.current
    if (next) {
      focusAfterRender.current = null
      document.getElementById(next)?.focus({ preventScroll: true })
    }
  })

  function toggleSidebar() {
    if (desktop) {
      setDesktopFilters((open) => !open)
    } else {
      focusAfterRender.current = 'filters-close'
      setDrawerRequested(true)
    }
  }

  function closeDrawer() {
    focusAfterRender.current = 'filters-toggle'
    setDrawerRequested(false)
  }

  function restorePanel() {
    if (!maximized) return
    focusAfterRender.current = `${maximized}-size`
    setMaximized(null)
  }

  function focusSelection() {
    if (mobile && !detailsOpen) {
      setMobileDockBeforeDetails({ incidents: incidentsExpanded, stats: statsExpanded, preferred: preferredPanel })
      setMobileDockOverride(false)
    }
    if (maximized) restorePanel()
    if (drawerOpen) {
      setDrawerRequested(false)
      focusAfterRender.current = 'details-title'
    } else if (mobile && maximized) {
      focusAfterRender.current = 'details-title'
    }
  }

  function onWorkspaceKey(event: KeyboardEvent) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || !(event.target instanceof Element)) return
    if (drawerOpen && event.key === 'Tab') {
      const dialog = document.getElementById('dashboard-filters')
      const controls = Array.from(dialog?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, a[href], [tabindex="0"]',
      ) ?? []).filter((control) => control.getClientRects().length > 0)
      const first = controls[0]
      const last = controls.at(-1)
      if (event.shiftKey ? event.target === first : event.target === last) {
        event.preventDefault()
        const destination = event.shiftKey ? last : first
        destination?.focus()
      }
    }
    if (event.key !== 'Escape' || event.target.closest('select, [role="combobox"]')) return
    if (event.target instanceof HTMLInputElement && event.target.type === 'search' && event.target.value) return
    if (drawerOpen) closeDrawer()
    else if (maximized) restorePanel()
    else if (detailsOpen && event.target.closest('[aria-labelledby="details-title"]')) {
      if (mobile && detailsExpanded) {
        focusAfterRender.current = 'details-size'
        setDetailsExpanded(false)
      } else closeDetails()
    } else return
    event.preventDefault()
  }

  function openTrain(identity: TrainIdentity, center: boolean, pendingMarker = false) {
    if (!selected.selectTrain(identity, center, pendingMarker)) return
    setTripSelection(null)
    setStationSelection(null)
    setManualStationCenter(null)
    setDetailsOpen(true)
    focusSelection()
  }

  function openStation(id: string, name: string | null, tab: StationTab, center: boolean) {
    selected.clearSelection()
    setTripSelection(null)
    setManualStationCenter(null)
    setStationSelection((previous) => ({ id, name, tab, center, revision: (previous?.revision ?? 0) + 1 }))
    setCatalogRequested(true)
    setDetailsOpen(true)
    focusSelection()
  }

  function openTrip(tripId: string) {
    selected.clearSelection()
    setStationSelection(null)
    setManualStationCenter(null)
    setTripSelection(tripId)
    setDetailsOpen(true)
    focusSelection()
  }

  function toggleLayer(layer: keyof typeof layers, visible: boolean) {
    if (layer === 'stations' && visible) setCatalogRequested(true)
    if (layer === 'incidents' && visible) {
      setPreferredPanel('incidents')
      setIncidentsExpanded(true)
    }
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
    if (mobile && mobileDockBeforeDetails) {
      if (!mobileDockOverride) {
        setIncidentsExpanded(mobileDockBeforeDetails.incidents)
        setStatsExpanded(mobileDockBeforeDetails.stats)
        setPreferredPanel(mobileDockBeforeDetails.preferred)
      }
      setMobileDockBeforeDetails(null)
      setMobileDockOverride(false)
    }
    focusAfterRender.current = 'details-open'
    setDetailsOpen(false)
    setDetailsExpanded(false)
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
        inert={drawerOpen}
        onToggleSidebar={toggleSidebar}
      />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">

        <Sidebar
          open={sidebarOpen}
          drawer={drawerOpen}
          onClose={closeDrawer}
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

        <main inert={drawerOpen} className="flex min-w-0 flex-1 flex-col overflow-hidden">

          <div className="map-workspace relative min-h-0 flex-1" data-details={detailsOpen} data-details-expanded={detailsExpanded} inert={covered}>
            <div className="map-frame absolute inset-0" inert={mobile && detailsOpen && detailsExpanded}>

              <TrainMap
                theme={theme}
                covered={covered}
                presentation={presentation}
                onPresented={setPresented}
                trail={selected.trailGeoJson}
                selectedMarker={selected.markerIdentity}
                coordinates={selected.coordinates}
                following={selected.following}
                cycle={cycle}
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

              <div className="map-count map-card absolute left-3 top-3 z-10 w-51 max-w-[calc(100%-5rem)] px-3 py-2.5">
                <p className="flex items-center gap-1.5 text-xs font-medium text-app-muted">
                  <TrainFront size={15} className="shrink-0 text-app-accent" aria-hidden="true" />
                  Trens segons els filtres
                </p>
                <p className="flex items-baseline gap-2 leading-none">
                  <output aria-label="Trens segons els filtres" aria-live="off" className="mt-1 text-[1.85rem] font-semibold tabular-nums">{count?.count ?? '—'}</output>
                  <span className="text-[11px] text-app-muted tabular-nums">{count ? `${count.total} en circulació` : ''}</span>
                </p>
                <div className="mt-1 min-h-8 border-t border-app-border pt-1 text-[11px] leading-3.5 text-app-muted">
                  <p>{connection === 'loading' ? 'Carregant la simulació…'
                    : issue ? 'Últimes dades confirmades'
                    : !positions || mapPending ? 'Actualitzant…' : 'Posicions confirmades'}</p>
                  {count && <p className="tabular-nums">
                    Minut · <time dateTime={count.minute}>{formatTrainTime(count.minute)}</time>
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
                <div className="mt-1 min-h-8 text-xs text-app-muted">
                  {emptyMessage && <p>{emptyMessage}</p>}
                </div>
              </div>

              {/* Panell contextual */}
              {!detailsOpen && (
                <button
                  type="button"
                  id="details-open"
                  onClick={() => {
                    focusAfterRender.current = 'details-title'
                    setDetailsOpen(true)
                  }}
                  aria-label="Mostrar informació"
                  title="Mostrar informació"
                  className="map-info-button icon-control map-control absolute right-2.5 top-41 z-10"
                >
                  <Info size={18} aria-hidden="true" />
                </button>
              )}

            </div>

            {detailsOpen && (
              <DetailsPanel
                title={tripSelection ? 'Fitxa del viatge històric' : stationSelection ? 'Fitxa de l’estació'
                  : selected.selection ? 'Fitxa del tren' : 'Informació'}
                icon={tripSelection ? History : stationSelection ? MapPin : selected.selection ? TrainFront : Info}
                onClose={closeDetails}
                expanded={detailsExpanded}
                onToggleExpanded={() => setDetailsExpanded((open) => !open)}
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
                    epoch={presentationEpoch}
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
                      ? <TrainDetails train={selected.train} updating={!positions && connected} offline={!positions && !connected} />
                      : selected.lastObservation ? <LastTrainObservation train={selected.lastObservation} />
                        : <p className="break-all text-sm font-medium">{selected.selection.train_id}</p>}
                    {selected.availability !== 'visible' && (
                      <p role={selected.availability === 'updating' ? undefined : 'status'} className="text-sm text-app-warning">
                          {availabilityMessages[selected.availability]}
                        </p>
                    )}
                    {selected.availability === 'hidden' && selected.canReveal && (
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
                      canLocate={Boolean(selected.coordinates)}
                      canShowTrail={Boolean(selected.coordinates)}
                      following={selected.following}
                      showTrail={selected.showTrail}
                      trailError={Boolean(selected.trailError)}
                      trailStatus={selected.availability !== 'visible' ? '' : selected.trailError
                        ? `Estela · ${selected.trailError}`
                        : selected.trailIsHistory ? 'Històric verificat · estela pendent d’actualitzar'
                          : selected.trailHasLine ? '' : selected.trailPending ? 'Actualitzant l’estela…'
                            : 'No hi ha prou punts d’estela verificats.'}
                      onCenter={selected.centerTrain}
                      onFollow={selected.setFollowing}
                      onShowTrail={selected.setShowTrail}
                    />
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

          <div inert={covered} className="credits border-t border-app-border bg-app-panel px-3 py-1 text-[11px] text-app-muted">
            <p>Simulació de trànsit històric</p>
            {Boolean(metadata?.credits.length) && !desktop && (
              <button type="button" className="min-h-6 rounded px-2 underline hover:text-app-text"
                aria-expanded={creditsOpen} aria-controls="data-credits" onClick={() => setCreditsOpen((open) => !open)}>
                Fonts de dades
              </button>
            )}
            <div id="data-credits" className="credit-links" hidden={!desktop && !creditsOpen}>
              {metadata?.credits.map((credit) => (
                <a key={credit.source} href={credit.url} className="underline hover:text-app-text">
                  {credit.text} · {credit.licence}
                </a>
              ))}
            </div>
          </div>

          <div className="workspace-dock flex shrink-0 flex-col" data-covered={covered}>
            {layers.incidents && (
              <IncidentsPanel
                {...incidents}
                connected={connected}
                expanded={visibleIncidents}
                maximized={maximized === 'incidents'}
                covered={maximized === 'stats'}
                onToggleMaximized={() => maximized === 'incidents' ? restorePanel() : setMaximized('incidents')}
                onToggleExpanded={() => {
                  if (mobile && detailsOpen) setMobileDockOverride(true)
                  setPreferredPanel('incidents')
                  setIncidentsExpanded(!visibleIncidents)
                }}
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
              alongsideIncidents={layers.incidents && visibleIncidents}
              queryExpanded={showStats}
              requested={statsRequested}
              expanded={visibleStats}
              maximized={maximized === 'stats'}
              covered={maximized === 'incidents'}
              onToggleExpanded={() => {
                if (mobile && detailsOpen) setMobileDockOverride(true)
                setStatsRequested(true)
                setPreferredPanel('stats')
                setStatsExpanded(!visibleStats)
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
