import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { Map, NavigationControl, ScaleControl, setWorkerUrl } from 'maplibre-gl'
import type { FilterSpecification, GeoJSONSource, MapSourceDataEvent } from 'maplibre-gl'
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { LoaderCircle, LocateFixed, AlertTriangle } from 'lucide-react'

import 'maplibre-gl/dist/maplibre-gl.css'
import type { ColorTheme } from '../../hooks/useTheme'
import { paintMapTheme, prioritizeCities } from './mapTheme'
import { registerTrainImages, TRAIN_SOURCE, trainSymbolLayer } from './trainSymbols'
import MapLegend from './MapLegend'
import { canKeepTrainMarkers } from './trainGeoJson'
import type { TrainPresentation } from './trainGeoJson'
import type { TrailGeoJson, TrainCoordinates } from './trailGeoJson'
import type { TrainIdentity } from '../../utils/trainIdentity'

import {
  MAP_STYLE,
  CATALONIA_CENTER,
  INITIAL_ZOOM,
  CATALONIA_BOUNDS,
} from '../../config/map'

import { networkRequestError } from '../../api/network'
import { useTrackLayer } from '../../hooks/useTrackLayer'
import type { StationGeoJson } from '../../types/network'
import { trackTolerance, trackViewport, TRACKS_MIN_ZOOM } from '../../utils/trackBounds'
import type { TrackTolerance, TrackViewport } from '../../utils/trackBounds'
import { addNetworkLayers, highlightStation, setStationVisibility, STATIONS, STATION_NAMES, TRACKS } from './networkLayers'
import { createTrainCamera } from './trainCamera'

setWorkerUrl(mapWorkerUrl)

const MAP_LOAD_TIMEOUT_MS = 20_000
const SELECTED_LAYER = 'selected-live-train'
const TRAIL_SOURCE = 'live-train-trail'

function haloFilter(id: string | null, trip?: string | null): FilterSpecification {
  return ['all', ['==', ['get', 'train_id'], id ?? ''], ['==', ['coalesce', ['get', 'trip_id'], ''], trip ?? '']]
}

interface TrainMapProps {
  theme: ColorTheme
  covered: boolean
  presentation: TrainPresentation
  onPresented: (presentation: TrainPresentation) => void
  trail: TrailGeoJson
  selectedMarker: TrainIdentity | null
  coordinates?: TrainCoordinates
  following: boolean
  cycle: number
  centerRequest: { trainId: string } | null
  onSelectTrain: (train: TrainIdentity) => void
  onManualPan: () => void
  tracksVisible: boolean
  stationsVisible: boolean
  stations: StationGeoJson
  selectedStationId: string | null
  stationCenter: { coordinates: [number, number] } | null
  onSelectStation: (stationId: string) => void
}

export default function TrainMap({
  theme, covered, presentation, onPresented, trail, selectedMarker, coordinates, following, cycle, centerRequest, onSelectTrain, onManualPan,
  tracksVisible, stationsVisible, stations, selectedStationId, stationCenter, onSelectStation,
}: TrainMapProps) {
  const selectedId = selectedMarker?.train_id ?? null
  const selectedTrip = selectedMarker?.trip_id
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<Map | null>(null)
  const submitted = useRef<TrainPresentation | null>(null)
  const cancelPresentation = useRef<(() => void) | null>(null)
  const markersMasked = useRef(true)
  const retryStyle = useRef<(() => void) | null>(null)
  const handledCenter = useRef<TrainMapProps['centerRequest']>(null)

  const handledStationCenter = useRef<TrainMapProps['stationCenter']>(null)
  const trainCamera = useRef<ReturnType<typeof createTrainCamera> | null>(null)
  const [viewport, setViewport] = useState<(TrackViewport & { tolerance: TrackTolerance }) | null>(null)
  const [moving, setMoving] = useState(false)
  const { data: trackData, visible: showTracks, error: trackError, pending: tracksPending, partial: partialTracks } =
    useTrackLayer(viewport, tracksVisible, moving)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<{ message: string; retryable: boolean } | null>(null)

  const syncPresentation = useEffectEvent((map: Map | null) => {
    const source = map?.getSource<GeoJSONSource>(TRAIN_SOURCE)
    if (!map || !source || submitted.current === presentation) return
    cancelPresentation.current?.()

    function maskMarkers(map: Map, masked: boolean) {
      if (markersMasked.current === masked) return
      markersMasked.current = masked
      map.setPaintProperty(TRAIN_SOURCE, 'icon-opacity', masked ? 0 : 1)
      map.setPaintProperty(SELECTED_LAYER, 'circle-stroke-opacity', masked ? 0 : 1)
    }

    // Keep source tiles in use while masking markers that no longer belong to this context.
    if (!canKeepTrainMarkers(submitted.current, presentation)) maskMarkers(map, true)
    submitted.current = presentation

    let active = true
    let contentApplied = false
    function onContent(event: MapSourceDataEvent) {
      if (event.sourceId === TRAIN_SOURCE && event.sourceDataType === 'content' && !event.tile && source?.loaded()) {
        contentApplied = true
      }
    }

    function onRender() {
      if (map?.getSource(TRAIN_SOURCE) !== source || !map?.isSourceLoaded(TRAIN_SOURCE)) return
      if (markersMasked.current && presentation.trains.features.length) {
        maskMarkers(map, false)
        return // The opacity change takes effect on the following render.
      }
      cancel()
      onPresented(presentation)
    }

    function cancel() {
      active = false
      map?.off('sourcedata', onContent)
      map?.off('render', onRender)
    }

    cancelPresentation.current = cancel
    map.on('sourcedata', onContent)
    // MapLibre 6 can coalesce setData calls and resolves the promise when its queue drains.
    // A final content event also distinguishes a successful worker update from an error.
    void source.setData(presentation.trains).then(() => {
      if (!active || !contentApplied || map.getSource(TRAIN_SOURCE) !== source) return
      map.on('render', onRender)
      map.triggerRepaint()
    })
  })

  useLayoutEffect(() => {
    syncPresentation(mapRef.current)
  }, [presentation])

  useLayoutEffect(() => {
    const map = mapRef.current
    if (!map?.getLayer(SELECTED_LAYER)) return
    map.setLayoutProperty(SELECTED_LAYER, 'visibility', selectedId ? 'visible' : 'none')
    map.setFilter(SELECTED_LAYER, haloFilter(selectedId, selectedTrip))
  }, [selectedId, selectedTrip])

  useLayoutEffect(() => {
    const map = mapRef.current
    const source = map?.getSource<GeoJSONSource>(TRAIL_SOURCE)
    if (!map || !source) return
    const layers = [TRAIL_SOURCE, `${TRAIL_SOURCE}-outline`]
    const visible = trail.features.length > 0
    // Hide an invalidated journey immediately, even while the worker still has its tiles.
    if (!visible) {
      for (const layer of layers) map.setLayoutProperty(layer, 'visibility', 'none')
    }
    let active = true
    void source.setData(trail).then(() => {
      if (active && visible && map.getLayoutProperty(TRAIL_SOURCE, 'visibility') === 'none') {
        for (const layer of layers) map.setLayoutProperty(layer, 'visibility', 'visible')
      }
    })
    return () => { active = false }
  }, [trail])

  const lon = coordinates?.[0]
  const lat = coordinates?.[1]
  const syncCamera = useEffectEvent(() => {
    const map = mapRef.current
    if (!map?.getLayer(TRAIN_SOURCE) || !trainCamera.current) return
    const centerNow = centerRequest?.trainId === selectedId && centerRequest !== handledCenter.current
    if (!selectedId || lon === undefined || lat === undefined) {
      trainCamera.current.cancel()
      return
    }
    const centered = trainCamera.current.sync([lon, lat], following, centerNow)
    if (centerNow && centered) handledCenter.current = centerRequest
  })

  useLayoutEffect(() => {
    // Cleanup runs before a different journey or presentation context can recenter the map.
    return () => trainCamera.current?.cancel()
  }, [following, selectedId, selectedTrip, presentation.epoch, cycle])

  useLayoutEffect(() => {
    syncCamera()
  }, [lon, lat, following, centerRequest, selectedId, selectedTrip, presentation.epoch, cycle])

  const centerStation = useEffectEvent(() => {
    const map = mapRef.current
    if (!map?.getLayer(STATIONS) || !stationCenter || handledStationCenter.current === stationCenter) return
    handledStationCenter.current = stationCenter
    map.jumpTo({ center: stationCenter.coordinates, zoom: Math.max(map.getZoom(), 11) })
  })

  useLayoutEffect(() => {
    centerStation()
  }, [stationCenter])

  useLayoutEffect(() => {
    const map = mapRef.current
    if (trackData) void map?.getSource<GeoJSONSource>(TRACKS)?.setData(trackData)
  }, [trackData])

  useLayoutEffect(() => {
    const map = mapRef.current
    if (map?.getLayer(TRACKS)) map.setLayoutProperty(TRACKS, 'visibility', showTracks ? 'visible' : 'none')
  }, [showTracks])

  useLayoutEffect(() => {
    void mapRef.current?.getSource<GeoJSONSource>(STATIONS)?.setData(stations)
  }, [stations])

  useLayoutEffect(() => {
    const map = mapRef.current
    if (map?.getLayer(STATIONS)) setStationVisibility(map, stationsVisible)
  }, [stationsVisible])

  useLayoutEffect(() => {
    const map = mapRef.current
    if (map?.getLayer(STATIONS)) highlightStation(map, selectedStationId)
  }, [selectedStationId])

  const selectAtPoint = useEffectEvent((map: Map, point: [number, number]) => {
    if (!map.getLayer(TRAIN_SOURCE)) return
    type Candidate = { kind: 'train'; train: TrainIdentity } | { kind: 'station'; stationId: string }
    const candidates = new globalThis.Map<string, Candidate>()
    // Train markers are drawn over stations. Repeated clicks cycle through every hit.
    for (const feature of map.queryRenderedFeatures(point, { layers: [TRAIN_SOURCE, STATIONS, STATION_NAMES] })) {
      const properties = feature.properties
      if (feature.layer.id === TRAIN_SOURCE) {
        if (markersMasked.current) continue
        const train = presentation.trains.features.find(({ properties: current }) => current.train_id === properties.train_id
          && (current.trip_id ?? null) === (properties.trip_id ?? null))
        if (train) candidates.set(`train:${train.properties.train_id}`, { kind: 'train', train: train.properties })
      } else if (typeof properties.station_id === 'string') {
        candidates.set(`station:${properties.station_id}`, { kind: 'station', stationId: properties.station_id })
      }
    }
    const keys = [...candidates.keys()]
    if (!keys.length) return
    const current = keys.indexOf(selectedStationId ? `station:${selectedStationId}` : `train:${selectedId}`)
    const next = candidates.get(keys[(current + 1) % keys.length])
    if (next?.kind === 'train') onSelectTrain(next.train)
    if (next?.kind === 'station') onSelectStation(next.stationId)
  })
  const notifyManualPan = useEffectEvent(() => {
    trainCamera.current?.cancel()
    onManualPan()
  })
  const initialLayers = useEffectEvent((map: Map) => {
    prioritizeCities(map)
    addNetworkLayers(map, stations, trackData)
    if (showTracks) map.setLayoutProperty(TRACKS, 'visibility', 'visible')
    setStationVisibility(map, stationsVisible)
    highlightStation(map, selectedStationId)
    map.addSource(TRAIL_SOURCE, { type: 'geojson', data: trail })
    for (const outline of [true, false]) {
      map.addLayer({
        id: outline ? `${TRAIL_SOURCE}-outline` : TRAIL_SOURCE,
        type: 'line',
        source: TRAIL_SOURCE,
        layout: { 'line-cap': 'round', 'line-join': 'round', visibility: trail.features.length ? 'visible' : 'none' },
        paint: {
          'line-color': outline ? '#09121a' : ['get', 'color'],
          'line-width': outline ? 5 : 3,
          'line-opacity': 0.9,
          'line-dasharray': [2, 1.5],
        },
      })
    }
    map.addSource(TRAIN_SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    map.addLayer({
      id: SELECTED_LAYER,
      type: 'circle',
      source: TRAIN_SOURCE,
      filter: haloFilter(selectedId, selectedTrip),
      layout: { visibility: selectedId ? 'visible' : 'none' },
      paint: {
        'circle-stroke-opacity-transition': { duration: 0 },
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 6, 8, 8, 11, 11, 16, 15],
        'circle-opacity': 0,
        'circle-stroke-opacity': 0,
        'circle-stroke-width': 2,
      },
    })
    registerTrainImages(map)
    map.addLayer(trainSymbolLayer)
    paintMapTheme(map, theme)
  })

  // Paint changes leave the operational sources, tiles and submitted presentation intact.
  useLayoutEffect(() => {
    const map = mapRef.current
    if (map?.getLayer(TRAIN_SOURCE)) paintMapTheme(map, theme)
  }, [theme])

  const viewportNeedsRefresh = useRef(false)
  const syncViewport = useEffectEvent((map: Map) => {
    if (!tracksVisible) return
    if (covered) {
      viewportNeedsRefresh.current = true
      return
    }
    viewportNeedsRefresh.current = false
    const bounds = map.getBounds()
    const zoom = map.getZoom()
    const next = zoom < TRACKS_MIN_ZOOM ? null : trackViewport(
      bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth(),
    )
    setViewport((previous) => {
      if (!next) return null
      const tolerance = trackTolerance(next, zoom, previous?.tolerance)
      return previous?.bbox === next.bbox && previous.expandedBbox === next.expandedBbox
        && previous.clipped === next.clipped && previous.tolerance === tolerance ? previous : { ...next, tolerance }
    })
  })

  const syncTrackMotion = useEffectEvent((moving: boolean) => {
    if (tracksVisible) setMoving(moving)
  })

  useLayoutEffect(() => {
    const map = mapRef.current
    if (tracksVisible && map?.getLayer(TRACKS)) {
      syncTrackMotion(map.isMoving())
      syncViewport(map)
    }
  }, [tracksVisible])

  useLayoutEffect(() => {
    if (!covered && viewportNeedsRefresh.current && mapRef.current) syncViewport(mapRef.current)
  }, [covered])

  useEffect(() => {
    let dispose: (() => void) | undefined
    // Defer setup so Strict Mode's first pass never creates a WebGL context.
    const setup = window.setTimeout(() => { dispose = initialize() }, 0)
    return () => {
      window.clearTimeout(setup)
      dispose?.()
    }

    function initialize() {
      if (!containerRef.current || mapRef.current) {
        return
      }

      let map: Map

      try {
        map = new Map({
          container: containerRef.current,
          style: MAP_STYLE,
          center: CATALONIA_CENTER,
          trackResize: false,
          zoom: INITIAL_ZOOM,
          minZoom: 5,
          maxZoom: 18,
          pitch: 0,
          bearing: 0,
          locale: {
            'Map.Title': 'Mapa',
            'NavigationControl.ZoomIn': 'Ampliar',
            'NavigationControl.ZoomOut': 'Reduir',
            'NavigationControl.ResetBearing': 'Arrossega per girar el mapa o fes clic per orientar-lo al nord',
            'AttributionControl.ToggleAttribution': 'Mostrar o ocultar l’atribució',
          },
        })
      } catch {
        const errorTimeout = window.setTimeout(() => {
          setError({ message: 'No s’ha pogut inicialitzar el mapa.', retryable: false })
          setLoading(false)
        }, 0)
        return () => window.clearTimeout(errorTimeout)
      }

      mapRef.current = map
      trainCamera.current = createTrainCamera(map)

      map.addControl(
        new NavigationControl({
          showCompass: true,
        }),
        'top-right',
      )

      map.addControl(
        new ScaleControl({
          unit: 'metric',
        }),
        'bottom-left',
      )

      let styleLoaded = false
      let loadTimeout: number | undefined
      function waitForStyle() {
        window.clearTimeout(loadTimeout)
        loadTimeout = window.setTimeout(() => {
          setLoading(false)
          setError({ message: 'El mapa ha trigat massa a carregar-se.', retryable: true })
        }, MAP_LOAD_TIMEOUT_MS)
      }
      waitForStyle()
      retryStyle.current = () => {
        if (styleLoaded) return
        setError(null)
        setLoading(true)
        waitForStyle()
        // Only retry a style that never installed the operational sources.
        map.setStyle(MAP_STYLE, { diff: false })
      }

      const updateViewport = () => syncViewport(map)

      map.on('style.load', () => {
        if (styleLoaded) return
        styleLoaded = true
        window.clearTimeout(loadTimeout)
        initialLayers(map)
        syncPresentation(map)
        syncCamera()
        centerStation()
        updateViewport()
        setLoading(false)
        setError(null)
      })

      map.on('movestart', (event) => {
        if (!('layoutResize' in event) && !('trainFollow' in event)) syncTrackMotion(true)
      })
      map.on('moveend', (event) => {
        if ('layoutResize' in event) return
        syncTrackMotion(false)
        updateViewport()
      })
      map.on('resize', updateViewport)
      map.on('click', ({ point }) => selectAtPoint(map, [point.x, point.y]))
      for (const layer of [TRAIN_SOURCE, STATIONS, STATION_NAMES]) {
        map.on('mouseenter', layer, () => { map.getCanvas().style.cursor = 'pointer' })
        map.on('mouseleave', layer, () => { map.getCanvas().style.cursor = '' })
      }
      map.on('dragstart', (event) => { if (event.originalEvent) notifyManualPan() })
      map.on('zoomend', () => syncCamera())
      const canvasContainer = map.getCanvasContainer()
      function onKeyDown(event: KeyboardEvent) {
        if (!event.shiftKey && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
          notifyManualPan()
        }
      }
      canvasContainer.addEventListener('keydown', onKeyDown)

      map.on('error', (event) => {
        console.error('MapLibre error:', event.error)
        if (!styleLoaded) {
          window.clearTimeout(loadTimeout)
          setLoading(false)
          setError({ message: 'No s’ha pogut carregar l’estil del mapa.', retryable: true })
        }
      })

      const resizeObserver = new ResizeObserver(() => {
        map.resize({ layoutResize: true })
      })

      resizeObserver.observe(containerRef.current)

      return () => {
        window.clearTimeout(loadTimeout)
        resizeObserver.disconnect()
        canvasContainer.removeEventListener('keydown', onKeyDown)
        cancelPresentation.current?.()
        submitted.current = null
        markersMasked.current = true
        retryStyle.current = null
        trainCamera.current?.dispose()
        trainCamera.current = null
        map.remove()
        mapRef.current = null
        handledCenter.current = null
        handledStationCenter.current = null
      }
    }
  }, [])

  function resetView() {
    onManualPan()
    trainCamera.current?.cancel()
    mapRef.current?.fitBounds(CATALONIA_BOUNDS, {
      padding: 40,
      duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450,
      maxZoom: 9,
    })
  }

  return (
    <div className="ocemt-map relative h-full w-full overflow-hidden">
      <div
        ref={containerRef}
        className="h-full w-full"
      />

      {loading && !error && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-app-bg/90">
          <div role="status" className="flex items-center gap-3 text-app-muted">
            <LoaderCircle
              size={22}
              aria-hidden="true"
              className="animate-spin text-app-accent"
            />
            Carregant el mapa...
          </div>
        </div>
      )}

      {error && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-app-bg">
          <div className="space-y-3 px-4 text-center">
            <p role="alert" className="flex items-center justify-center gap-2 text-sm text-app-error">
              <AlertTriangle size={20} aria-hidden="true" /> {error.message}
            </p>
            {error.retryable && <button type="button" onClick={() => retryStyle.current?.()}
              className="rounded-lg border border-app-border px-3 py-1.5 text-sm hover:bg-app-surface">
              Reintentar la càrrega del mapa
            </button>}
          </div>
        </div>
      )}

      {!loading && !error && (
        <div className="map-legend-position absolute bottom-16 left-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-col items-start gap-1 sm:bottom-12">
          {tracksVisible && (
            <p role="status" className="map-card absolute bottom-full left-0 mb-1 w-max max-w-[min(18rem,80vw)] px-2 py-1 text-xs text-app-muted empty:hidden">
              {!viewport ? 'Amplia el mapa per veure les vies.'
                : trackError ? `Vies · ${networkRequestError(trackError)}`
                : tracksPending ? (partialTracks && trackData ? 'Vies · Carregant la zona nova…' : 'Carregant les vies…')
                : partialTracks ? 'Vies · Cobertura parcial.' : null}
            </p>
          )}
          <MapLegend theme={theme} />
        </div>
      )}
      {!loading && !error && (
        <button
          type="button"
          onClick={resetView}
          className="map-reset-button icon-control map-control absolute right-2.5 top-30 z-10"
          title="Centrar Catalunya"
          aria-label="Centrar Catalunya"
        >
          <LocateFixed size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
