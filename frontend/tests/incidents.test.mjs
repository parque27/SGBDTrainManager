import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  detectedLineColor, findDetectedTrain, findIncidentStation, findIncidentTrain, formatDetectedDelay,
  incidentLine, incidentTrainLocation, incidentTypeLabel, summarizeIncidents,
} from '../src/utils/incidents.ts'
import { filterTrainPositions } from '../src/utils/trainFilters.ts'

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
