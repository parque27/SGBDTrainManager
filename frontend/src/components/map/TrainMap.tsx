import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { Map, NavigationControl, ScaleControl, setWorkerUrl } from 'maplibre-gl'
import type { GeoJSONSource } from 'maplibre-gl'
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { LoaderCircle, MapPin, AlertTriangle } from 'lucide-react'

import 'maplibre-gl/dist/maplibre-gl.css'
import type { TrainGeoJson } from './trainGeoJson'
import type { TrailGeoJson, TrainCoordinates } from './trailGeoJson'
import type { TrainIdentity } from '../../utils/trainIdentity'

import {
  MAP_STYLE,
  CATALONIA_CENTER,
  INITIAL_ZOOM,
  CATALONIA_BOUNDS,
} from '../../config/map'

setWorkerUrl(mapWorkerUrl)

const MAP_LOAD_TIMEOUT_MS = 20_000
const TRAIN_SOURCE = 'live-trains'
const SELECTED_LAYER = 'selected-live-train'
const TRAIL_SOURCE = 'live-train-trail'

interface TrainMapProps {
  trains: TrainGeoJson
  trail: TrailGeoJson
  selectedId: string | null
  coordinates?: TrainCoordinates
  following: boolean
  centerRequest: { trainId: string } | null
  onSelectTrain: (train: TrainIdentity) => void
  onManualPan: () => void
}

export default function TrainMap({
  trains, trail, selectedId, coordinates, following, centerRequest, onSelectTrain, onManualPan,
}: TrainMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<Map | null>(null)
  const handledCenter = useRef<TrainMapProps['centerRequest']>(null)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useLayoutEffect(() => {
    const map = mapRef.current
    const source = map?.getSource<GeoJSONSource>(TRAIN_SOURCE)
    if (!map || !source) return

    map.setLayoutProperty(TRAIN_SOURCE, 'visibility', trains.features.length ? 'visible' : 'none')
    void source.setData(trains)
  }, [trains])

  useLayoutEffect(() => {
    const map = mapRef.current
    if (!map?.getLayer(SELECTED_LAYER)) return
    map.setLayoutProperty(SELECTED_LAYER, 'visibility', selectedId ? 'visible' : 'none')
    map.setFilter(SELECTED_LAYER, ['==', ['get', 'train_id'], selectedId ?? ''])
  }, [selectedId])

  useLayoutEffect(() => {
    void mapRef.current?.getSource<GeoJSONSource>(TRAIL_SOURCE)?.setData(trail)
  }, [trail])

  const lon = coordinates?.[0]
  const lat = coordinates?.[1]
  const syncCamera = useEffectEvent(() => {
    const map = mapRef.current
    if (!map?.getLayer(TRAIN_SOURCE) || lon === undefined || lat === undefined || map.isZooming()) return
    const centerNow = centerRequest?.trainId === selectedId && centerRequest !== handledCenter.current
    if (!following && !centerNow) return
    if (centerNow) handledCenter.current = centerRequest
    const center = map.getCenter()
    if (Math.abs(center.lng - lon) > 1e-8 || Math.abs(center.lat - lat) > 1e-8) map.jumpTo({ center: [lon, lat] })
  })

  useLayoutEffect(() => {
    syncCamera()
  }, [lon, lat, following, centerRequest, selectedId])

  const selectAtPoint = useEffectEvent((candidates: TrainIdentity[]) => {
    // Repeated clicks cycle through markers that overlap at this pixel.
    if (!candidates.length) return
    const index = candidates.findIndex(({ train_id }) => train_id === selectedId)
    onSelectTrain(candidates[(index + 1) % candidates.length])
  })
  const notifyManualPan = useEffectEvent(() => onManualPan())
  const initialLayers = useEffectEvent((map: Map) => {
    map.addSource(TRAIL_SOURCE, { type: 'geojson', data: trail })
    map.addLayer({
      id: TRAIL_SOURCE,
      type: 'line',
      source: TRAIL_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 0.9, 'line-dasharray': [2, 1.5] },
    })
    map.addSource(TRAIN_SOURCE, { type: 'geojson', data: trains })
    map.addLayer({
      id: TRAIN_SOURCE,
      type: 'circle',
      source: TRAIN_SOURCE,
      layout: { visibility: trains.features.length ? 'visible' : 'none' },
      paint: {
        'circle-color': ['get', 'markerColor'],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 3, 10, 5, 16, 8],
        'circle-stroke-color': '#f1f5f9',
        'circle-stroke-width': 1.25,
      },
    })
    map.addLayer({
      id: SELECTED_LAYER,
      type: 'circle',
      source: TRAIN_SOURCE,
      filter: ['==', ['get', 'train_id'], selectedId ?? ''],
      layout: { visibility: selectedId ? 'visible' : 'none' },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 6, 10, 8, 16, 11],
        'circle-opacity': 0,
        'circle-stroke-color': '#67e8f9',
        'circle-stroke-width': 2,
      },
    })
  })

  useEffect(() => {
    if (!containerRef.current || mapRef.current) {
      return
    }

    let map: Map

    try {
      map = new Map({
        container: containerRef.current,
        style: MAP_STYLE,
        center: CATALONIA_CENTER,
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
        setError('No s’ha pogut inicialitzar el mapa.')
        setLoading(false)
      }, 0)
      return () => window.clearTimeout(errorTimeout)
    }

    mapRef.current = map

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
    const loadTimeout = window.setTimeout(() => {
      setLoading(false)
      setError('El mapa ha trigat massa a carregar-se.')
    }, MAP_LOAD_TIMEOUT_MS)

    map.once('style.load', () => {
      styleLoaded = true
      initialLayers(map)
      syncCamera()
    })

    map.on('click', TRAIN_SOURCE, (event) => {
      const candidates = new globalThis.Map<string, TrainIdentity>()
      for (const feature of event.features ?? []) {
        const id: unknown = feature.properties.train_id
        const trip: unknown = feature.properties.trip_id
        if (typeof id === 'string') candidates.set(id, { train_id: id, trip_id: typeof trip === 'string' ? trip : null })
      }
      selectAtPoint([...candidates.values()])
    })
    map.on('mouseenter', TRAIN_SOURCE, () => { map.getCanvas().style.cursor = 'pointer' })
    map.on('mouseleave', TRAIN_SOURCE, () => { map.getCanvas().style.cursor = '' })
    map.on('dragstart', (event) => {
      if (event.originalEvent) notifyManualPan()
    })
    map.on('zoomend', () => syncCamera())
    const canvasContainer = map.getCanvasContainer()
    function onKeyDown(event: KeyboardEvent) {
      if (!event.shiftKey && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
        notifyManualPan()
      }
    }
    canvasContainer.addEventListener('keydown', onKeyDown)

    map.once('load', () => {
      window.clearTimeout(loadTimeout)
      setLoading(false)
      setError(null)
    })

    map.on('error', (event) => {
      console.error('MapLibre error:', event.error)
      if (!styleLoaded) {
        window.clearTimeout(loadTimeout)
        setLoading(false)
        setError('No s’ha pogut carregar l’estil del mapa.')
      }
    })

    const resizeObserver = new ResizeObserver(() => {
      map.resize()
    })

    resizeObserver.observe(containerRef.current)

    return () => {
      window.clearTimeout(loadTimeout)
      resizeObserver.disconnect()
      canvasContainer.removeEventListener('keydown', onKeyDown)
      map.remove()
      mapRef.current = null
      handledCenter.current = null
    }
  }, [])

  function resetView() {
    onManualPan()
    mapRef.current?.fitBounds(CATALONIA_BOUNDS, {
      padding: 40,
      duration: 800,
      maxZoom: 9,
    })
  }

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div
        ref={containerRef}
        className="h-full w-full"
      />

      {loading && !error && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-app-bg/90">
          <div className="flex items-center gap-3 text-app-muted">
            <LoaderCircle
              size={22}
              className="animate-spin text-app-accent"
            />
            Carregant el mapa...
          </div>
        </div>
      )}

      {error && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-app-bg">
          <div className="flex items-center gap-3 text-red-400">
            <AlertTriangle size={20} />
            {error}
          </div>
        </div>
      )}

      {!loading && !error && (
        <button
          type="button"
          onClick={resetView}
          className="absolute right-2.5 top-28 z-10 flex h-9 w-9 items-center justify-center rounded-md border border-app-border bg-app-panel shadow-lg hover:bg-app-surface"
          title="Centrar Catalunya"
          aria-label="Centrar Catalunya"
        >
          <MapPin size={18} />
        </button>
      )}
    </div>
  )
}
