import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Map, NavigationControl, ScaleControl, setWorkerUrl } from 'maplibre-gl'
import type { GeoJSONSource } from 'maplibre-gl'
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { LoaderCircle, MapPin, AlertTriangle } from 'lucide-react'

import 'maplibre-gl/dist/maplibre-gl.css'
import type { TrainGeoJson } from './trainGeoJson'

import {
  MAP_STYLE,
  CATALONIA_CENTER,
  INITIAL_ZOOM,
  CATALONIA_BOUNDS,
} from '../../config/map'

setWorkerUrl(mapWorkerUrl)

const MAP_LOAD_TIMEOUT_MS = 20_000
const TRAIN_SOURCE = 'live-trains'

export default function TrainMap({ trains }: { trains: TrainGeoJson }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<Map | null>(null)
  const trainsRef = useRef(trains)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useLayoutEffect(() => {
    trainsRef.current = trains
    const map = mapRef.current
    const source = map?.getSource<GeoJSONSource>(TRAIN_SOURCE)
    if (!map || !source) return

    map.setLayoutProperty(TRAIN_SOURCE, 'visibility', trains.features.length ? 'visible' : 'none')
    void source.setData(trains)
  }, [trains])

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
      map.addSource(TRAIN_SOURCE, { type: 'geojson', data: trainsRef.current })
      map.addLayer({
        id: TRAIN_SOURCE,
        type: 'circle',
        source: TRAIN_SOURCE,
        layout: { visibility: trainsRef.current.features.length ? 'visible' : 'none' },
        paint: {
          'circle-color': ['get', 'markerColor'],
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 3, 10, 5, 16, 8],
          'circle-stroke-color': '#f1f5f9',
          'circle-stroke-width': 1.25,
        },
      })
    })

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
      map.remove()
      mapRef.current = null
    }
  }, [])

  function resetView() {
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
