import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { toTrainGeoJson, neutralTrainColor } from '../src/components/map/trainGeoJson.ts'
import { trainSymbolLayer } from '../src/components/map/trainSymbols.ts'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const themeBootstrap = html.match(/<script>([\s\S]*?)<\/script>/)[1]

function initialTheme(preference, systemLight) {
  const dataset = { theme: 'dark' }
  runInNewContext(themeBootstrap, {
    document: { documentElement: { dataset } },
    matchMedia: () => ({ matches: systemLight }),
    localStorage: { getItem: () => {
      if (preference instanceof Error) throw preference
      return preference
    } },
  })
  return dataset
}

test('the first paint respects a theme choice and safely defaults to dark', () => {
  for (const value of [null, 'unrecognized', 'dark', new Error('inaccessible')]) {
    assert.equal(initialTheme(value, true).theme, 'dark')
  }
  assert.equal(initialTheme('light', false).theme, 'light')
  assert.deepEqual(initialTheme('system', true), { theme: 'light', themePreference: 'system' })
  assert.deepEqual(initialTheme('system', false), { theme: 'dark', themePreference: 'system' })
})

test('train symbols grow with zoom and participate in hit testing despite overlap', () => {
  const layout = trainSymbolLayer.layout
  assert.equal(layout['icon-overlap'], 'always')
  assert.equal(layout['icon-ignore-placement'], true)
  assert.equal(layout['icon-rotation-alignment'], 'viewport')
  const stops = layout['icon-size'].slice(3)
  for (let i = 2; i < stops.length; i += 2) {
    assert.ok(stops[i] > stops[i - 2])
    assert.ok(stops[i + 1] > stops[i - 1])
  }
  assert.notEqual(layout['icon-image'][2], layout['icon-image'][4])
  assert.equal(trainSymbolLayer.paint['icon-opacity'], 0)
})

test('train positions retain commercial colors, fallback color and trip identity', () => {
  const point = (train_id, color) => ({
    id: train_id,
    geometry: { type: 'Point', coordinates: [2.1, 41.4] },
    properties: { train_id, trip_id: 'trip-' + train_id, color },
  })
  const { features } = toTrainGeoJson([point('train-a', '0065b1'), point('train-b', 'invalid')])
  assert.deepEqual(features.map(({ properties }) => [properties.train_id, properties.trip_id, properties.markerColor]), [
    ['train-a', 'trip-train-a', '#0065b1'], ['train-b', 'trip-train-b', neutralTrainColor],
  ])
})
