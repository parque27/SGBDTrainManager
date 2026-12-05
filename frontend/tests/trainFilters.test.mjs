import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toTrainGeoJson } from '../src/components/map/trainGeoJson.ts'
import { initialTrainFilters } from '../src/types/filters.ts'
import { groupCommercialLines, matchesLineSearch, normalizeLineSearch } from '../src/utils/routeCatalog.ts'
import { commercialLineKey, filterTrainPositions, updateSelection } from '../src/utils/trainFilters.ts'

const train = (id, properties, geometry = { type: 'Point', coordinates: [2, 41] }) => ({
  type: 'Feature', id, properties: { train_id: id, ...properties }, geometry,
})

const features = Object.freeze([
  train('suburban', { service: 'rodalies', province: 'GIRONA', operator: 'renfe', line: 'R1' }),
  train('regional', { service: 'regional', province: 'GIRONA', operator: 'renfe', line: 'R11' }),
  train('other-operator', { service: 'regional', province: 'GIRONA', operator: 'fgc', line: 'R11' }),
  train('other-province', { service: 'rodalies', province: 'BARCELONA', operator: 'renfe', line: 'R1' }),
  train('other-service', { service: 'long_distance', province: 'GIRONA', operator: 'renfe', line: 'R1' }),
  train('unknown', { service: 'unknown', province: null, operator: 'renfe', line: 'Unlisted' }),
  train('missing', { service: null, province: null, operator: null, line: null }),
  train('invalid-position', { service: 'rodalies', province: 'GIRONA', operator: 'renfe', line: 'R1' }, null),
])

const snapshot = Object.freeze({
  type: 'FeatureCollection', features, simulated_at: '2026-11-05T07:00:00Z',
  snapshot_id: 1, count: features.length, total: features.length,
})

test('unrestricted filters retain unknown and null values, while empty selections match nothing', () => {
  assert.equal(filterTrainPositions(snapshot, initialTrainFilters), features)
  assert.deepEqual(filterTrainPositions(snapshot, { ...initialTrainFilters, services: new Set() }), [])
  assert.deepEqual(filterTrainPositions(snapshot, { ...initialTrainFilters, lines: new Set() }), [])
  assert.deepEqual(filterTrainPositions(null, initialTrainFilters), [])
})

test('combines values with OR and dimensions with AND using both parts of the line key', () => {
  const filtered = filterTrainPositions(snapshot, {
    services: new Set(['rodalies', 'regional']),
    province: 'GIRONA',
    lines: new Set([commercialLineKey('renfe', 'R1'), commercialLineKey('renfe', 'R11')]),
  })

  assert.deepEqual(filtered.map(({ id }) => id), ['suburban', 'regional', 'invalid-position'])
  assert.deepEqual(toTrainGeoJson(filtered).features.map(({ id }) => id), ['suburban', 'regional'])
  assert.equal(snapshot.total, 8)
  assert.equal(snapshot.features, features)
})

test('toggling a group or option builds a new explicit selection', () => {
  const all = ['R1', 'R11', 'S1']
  const some = updateSelection(null, all, ['R1', 'R11'], false)
  assert.deepEqual(some, new Set(['S1']))
  assert.deepEqual(updateSelection(some, all, ['R11'], true), new Set(['S1', 'R11']))
  assert.deepEqual(some, new Set(['S1']))
})

test('catalog groups direction variants by operator and name, preserving colors and search aliases', () => {
  const route = (route_id, operator, short_name, service, color, long_name = null) =>
    ({ route_id, operator, short_name, service, color, long_name })
  const groups = groupCommercialLines([
    route('first', 'renfe', 'R1', 'rodalies', null, 'Girona - Maçanet'),
    route('second', 'renfe', 'R1', 'rodalies', '7DBCEC', 'Maçanet - Girona'),
    route('third', 'fgc', 'R1', 'fgc', '#FF8000'),
    route('fourth', 'fgc', 'S1', null, 'invalid'),
    route('unnamed', 'fgc', null, 'fgc', null),
    route('missing-operator', null, 'XYZ', null, null),
  ])
  const [renfe, fgc, unclassified] = groups.flatMap(({ lines }) => lines)

  assert.deepEqual(groups.map(({ service }) => service), ['rodalies', 'fgc', null])
  assert.notEqual(renfe.key, fgc.key)
  assert.equal(renfe.showOperator && fgc.showOperator, true)
  assert.equal(renfe.color, '#7DBCEC')
  assert.equal(fgc.color, '#FF8000')
  assert.equal(unclassified.color, null)
  assert.equal(renfe.longNames.size, 2)
  assert.equal(matchesLineSearch(renfe, normalizeLineSearch('MACANET')), true)
})
