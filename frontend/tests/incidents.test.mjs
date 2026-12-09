import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  detectedLineColor, findDetectedTrain, findIncidentStation, findIncidentTrain, formatDetectedDelay,
  incidentLine, incidentTrainLocation, incidentTypeLabel, summarizeIncidents,
  acceptIncidentSnapshot, presentIncidentSnapshot, orderIncidentSnapshot, stableIncidentOrder,
  formatIncidentDetails,
} from '../src/utils/incidents.ts'
import { filterTrainPositions } from '../src/utils/trainFilters.ts'

test('translates known incident descriptions and formats the notification interval in Madrid', () => {
  assert.equal(formatIncidentDetails('whole trip cancelled; reported from 2026-11-02T04:25Z to 2026-11-02T13:37Z'),
    'Viatge complet cancel·lat. Notificat des de 2/11/26 5:25 fins a 2/11/26 14:37.')
  assert.equal(formatIncidentDetails('stops skipped; reported from 2026-11-02T18:46Z to 2026-11-02T20:15Z'),
    'Parades suprimides. Notificat des de 2/11/26 19:46 fins a 2/11/26 21:15.')
  assert.equal(formatIncidentDetails('whole trip cancelled'), 'Viatge complet cancel·lat.')
  assert.equal(formatIncidentDetails('stops skipped'), 'Parades suprimides.')
})

test('preserves unknown and malformed descriptions while decoding HTML entities', () => {
  for (const text of [
    'whole trip cancelled; reported from invalid to 2026-11-02T13:37Z',
    'stops skipped; reported from 2026-02-30T12:00Z to 2026-11-02T13:37Z',
    'whole trip cancelled; reported from 2026-11-02T04:25Z to',
    'whole trip cancelled; extra information',
  ]) assert.equal(formatIncidentDetails(text), text)
  assert.equal(formatIncidentDetails('Avís &amp; informació'), 'Avís & informació')
  assert.equal(formatIncidentDetails(null), '')
  assert.equal(formatIncidentDetails(undefined), '')
  assert.equal(formatIncidentDetails(''), '')
})

test('preserves order of common IDs while updating fields, removing missing and appending new detections', () => {
  const previous = ['A', 'B', 'C'].map((id) => ({ id, value: 1 }))
  const next = ['D', 'B', 'A'].map((id) => ({ id, value: 2 }))
  assert.deepEqual(stableIncidentOrder(previous, next, (item) => item.id),
    ['A', 'B', 'D'].map((id) => ({ id, value: 2 })))
})

test('resets incident order on a new Madrid day and preserves it within the day', () => {
  const previous = { simulated_at: '2026-11-05T22:58:00Z', events: [{ id: 'A' }, { id: 'B' }] }
  const next = { simulated_at: '2026-11-05T22:59:00Z', events: [{ id: 'B' }, { id: 'A' }] }
  assert.deepEqual(orderIncidentSnapshot(previous, next).events.map(({ id }) => id), ['A', 'B'])
  assert.deepEqual(orderIncidentSnapshot(previous, { ...next, simulated_at: '2026-11-05T23:00:00Z' }).events.map(({ id }) => id), ['B', 'A'])
  assert.deepEqual(orderIncidentSnapshot(undefined, next), next)
})

test('keeps the presentable zero count while an advanced snapshot waits and rejects older responses', () => {
  const first = { simulated_at: '2026-11-05T07:01:00Z', count: 0, incidents: [] }
  const future = { simulated_at: '2026-11-05T07:02:00Z', count: 1, incidents: [{ incident_id: 'a' }] }
  let snapshots = acceptIncidentSnapshot({}, first)
  snapshots = acceptIncidentSnapshot(snapshots, future)
  assert.equal(presentIncidentSnapshot(snapshots, Date.parse(first.simulated_at)).count, 0)
  assert.equal(presentIncidentSnapshot(snapshots, Date.parse(future.simulated_at)), snapshots.data)
  assert.equal(acceptIncidentSnapshot(snapshots, first), snapshots)
  assert.equal(presentIncidentSnapshot(snapshots, null), undefined)
  assert.equal(presentIncidentSnapshot({}, Date.parse(first.simulated_at)), undefined)
  assert.equal(presentIncidentSnapshot(snapshots, Date.parse('2026-11-06T00:00:00Z')), undefined)
})

test('filters known types locally and reports total and matching counts separately', () => {
  const incidents = [{ type: 'cancellation' }, { type: 'alert' }, { type: 'unexpected_stop' }, { type: 'other' }]
  const data = { count: 4, incidents }
  assert.deepEqual(summarizeIncidents(data, 'all'), { total: 4, matching: 4, incidents })
  assert.deepEqual(summarizeIncidents(data, 'alert'), { total: 4, matching: 1, incidents: [incidents[1]] })
  assert.deepEqual(summarizeIncidents({ count: 1, incidents: [incidents[0]] }, 'alert'),
    { total: 1, matching: 0, incidents: [] })
  assert.deepEqual(summarizeIncidents({ count: 0, incidents: [] }, 'all'), { total: 0, matching: 0, incidents: [] })
})

test('labels known incidents in Catalan and uses a generic label for other types', () => {
  assert.equal(incidentTypeLabel('cancellation'), 'Cancel·lació')
  assert.equal(incidentTypeLabel('alert'), 'Avís de servei')
  assert.equal(incidentTypeLabel('unexpected_stop'), 'Aturada inesperada')
  assert.equal(incidentTypeLabel('maintenance'), 'Incidència')
  assert.equal(incidentTypeLabel('constructor'), 'Incidència')
})

test('shows the duration at detection and preserves a missing delay', () => {
  assert.equal(formatDetectedDelay(905), '15 min 5 s de retard')
  assert.equal(formatDetectedDelay(10560), '176 min de retard')
  assert.equal(formatDetectedDelay(null), 'Retard no disponible')
  assert.equal(formatDetectedDelay(0), 'Puntual')
})

test('validates both train and trip and requires a unique trip-only match', () => {
  const current = { train_id: 'renfe:train', trip_id: 'renfe:trip@2026-11-05' }
  const other = { train_id: 'renfe:other', trip_id: current.trip_id }
  const previousTrip = 'renfe:trip@2026-11-04'
  assert.equal(findIncidentTrain(current, [other, current]), current)
  assert.equal(findIncidentTrain({ ...current, trip_id: previousTrip }, [current]), undefined)
  assert.equal(findIncidentTrain({ ...current, trip_id: null }, [current]), current)
  assert.equal(findIncidentTrain({ train_id: null, trip_id: current.trip_id }, [current]), current)
  assert.equal(findIncidentTrain({ train_id: null, trip_id: current.trip_id }, [current, other]), undefined)
  assert.equal(findIncidentTrain({ train_id: null, trip_id: null }, [current]), undefined)
})

test('resolves a station only by its exact identifier', () => {
  const station = { properties: { station_id: 'renfe:71801', name: 'Barcelona-Sants' } }
  const stations = new Map([[station.properties.station_id, station]])
  assert.equal(findIncidentStation({ station_id: 'renfe:71801' }, stations), station)
  assert.equal(findIncidentStation({ station_id: 'fgc:71801' }, stations), undefined)
  assert.equal(findIncidentStation({ station_id: null, station_name: 'Barcelona-Sants' }, stations), undefined)
})

test('uses the exact route color or an unambiguous color for the operator and line', () => {
  const routes = [
    { route_id: 'renfe:1', operator: 'renfe', short_name: 'R1', color: '7DBCEC' },
    { route_id: 'renfe:2', operator: 'renfe', short_name: 'R1', color: '000000' },
    { route_id: 'fgc:1', operator: 'fgc', short_name: 'R1', color: '00FF00' },
  ]
  assert.deepEqual(incidentLine({ route_id: 'renfe:1', operator: 'renfe', line: null }, routes),
    { name: 'R1', color: '#7DBCEC' })
  assert.deepEqual(incidentLine({ route_id: null, operator: 'fgc', line: 'R1' }, routes),
    { name: 'R1', color: '#00FF00' })
  assert.deepEqual(incidentLine({ route_id: null, operator: 'renfe', line: 'R1' }, routes),
    { name: 'R1', color: null })
  assert.deepEqual(incidentLine({ route_id: null, operator: null, line: 'R1' }, routes),
    { name: 'R1', color: null })
})

test('only locates a detection when the journey is identified and the current match is unique', () => {
  const train = { train_id: 'renfe:1', trip_id: 'renfe:00001@2026-11-05' }
  const event = { train: train.train_id, trip: train.trip_id }
  const other = { ...train, train_id: 'renfe:2' }
  assert.equal(findDetectedTrain(event, [train, other]), train)
  assert.equal(findDetectedTrain(event, [{ ...train, trip_id: 'previous' }]), undefined)
  assert.equal(findDetectedTrain(event, []), undefined)
  assert.equal(findDetectedTrain({ ...event, trip: null }, [train]), undefined)
  assert.equal(findDetectedTrain({ ...event, train: null }, [train]), train)
  assert.equal(findDetectedTrain({ ...event, train: null }, [train, other]), undefined)
  assert.equal(findDetectedTrain({ train: null, trip: null }, [train]), undefined)
})

test('location validates confirmed coordinates independently of map filters', () => {
  const properties = { train_id: 'renfe:1', trip_id: 'renfe:trip', service: 'rodalies' }
  const feature = { properties, geometry: { type: 'Point', coordinates: [1.65, 41.65] } }
  const snapshot = { features: [feature] }
  assert.equal(incidentTrainLocation(properties, null), 'updating')
  assert.equal(incidentTrainLocation(properties, { features: [] }), 'absent')
  assert.equal(incidentTrainLocation(properties, snapshot), 'available')
  assert.equal(incidentTrainLocation(properties, { features: [{ ...feature, geometry: null }] }), 'no-position')
  assert.equal(incidentTrainLocation(properties, {
    features: [{ ...feature, geometry: { type: 'Point', coordinates: [1.65, 91] } }],
  }), 'no-position')
  assert.deepEqual(filterTrainPositions(snapshot, { services: new Set(['fgc']), province: null, lines: null }), [])
  assert.equal(incidentTrainLocation(properties, snapshot), 'available')
})

test('resolves detected colors using operator evidence and treats conflicting or missing colors as neutral', () => {
  const routes = [
    { operator: 'renfe', short_name: 'R1', color: '7DBCEC' },
    { operator: 'fgc', short_name: 'R1', color: '00FF00' },
  ]
  const event = { line: 'R1', train: null, trip: null }
  assert.equal(detectedLineColor(event, routes), null)
  assert.equal(detectedLineColor(event, routes.slice(0, 1)), '#7DBCEC')
  assert.equal(detectedLineColor({ ...event, trip: 'fgc:001' }, routes), '#00FF00')
  assert.equal(detectedLineColor(event, routes, { operator: 'renfe' }), '#7DBCEC')
  assert.equal(detectedLineColor({ ...event, train: 'renfe:001', trip: 'fgc:001' }, routes), null)
  assert.equal(detectedLineColor(event, [...routes, { ...routes[0], color: null }], { operator: 'renfe' }), null)
  assert.equal(detectedLineColor(event, []), null)
})
