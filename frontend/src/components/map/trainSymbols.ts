import type { Map, SymbolLayerSpecification } from 'maplibre-gl'

export const TRAIN_SOURCE = 'live-trains'
export const trainOutlineColor = '#101b26'
const compact = 'ocemt-train-compact'
const detailed = 'ocemt-train-front'

// Signed-distance shapes in a 36px atlas, displayed at 2x pixel density.
function trainImage(withLights: boolean) {
  const size = 36
  const data = new Uint8Array(size * size * 4)
  const box = (x: number, y: number, w: number, h: number, r: number) => {
    const dx = Math.abs(x) - w + r
    const dy = Math.abs(y) - h + r
    return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r
  }
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const x = col + 0.5 - size / 2
      const y = row + 0.5 - size / 2
      const carriage = box(x, y + 1.5, 10, 11, 4)
      const feet = box(Math.abs(x) - 6, y - 10, 2, 3, 0.75)
      const windshield = box(x, y + 4.5, 6, 3, 1)
      const lamps = Math.hypot(Math.abs(x) - 4.5, y - 3.75) - 1.6
      const distance = Math.max(Math.min(carriage, feet), -windshield, withLights ? -lamps : -Infinity)
      data[(row * size + col) * 4 + 3] = Math.max(0, Math.min(255, Math.round(192 - 16 * distance)))
    }
  }
  return { width: size, height: size, data }
}

export const trainSymbolLayer: SymbolLayerSpecification = {
  id: TRAIN_SOURCE,
  type: 'symbol',
  source: TRAIN_SOURCE,
  layout: {
    'icon-image': ['step', ['zoom'], compact, 11, detailed],
    'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.69, 8, 0.94, 11, 1.35, 16, 1.85],
    'icon-overlap': 'always',
    'icon-ignore-placement': true,
    'icon-padding': 0,
    'icon-rotation-alignment': 'viewport',
    'icon-pitch-alignment': 'viewport',
  },
  paint: {
    'icon-opacity': 0,
    'icon-opacity-transition': { duration: 0 },
    'icon-color': ['get', 'markerColor'],
    'icon-halo-width': 1.25,
    'icon-halo-color': ['case', ['==', ['get', 'markerDark'], true], '#b8ccda', trainOutlineColor],
  },
}

export function registerTrainImages(map: Map) {
  map.addImage(compact, trainImage(false), { sdf: true, pixelRatio: 2 })
  map.addImage(detailed, trainImage(true), { sdf: true, pixelRatio: 2 })
}
