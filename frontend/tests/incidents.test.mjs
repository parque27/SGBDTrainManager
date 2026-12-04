import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  findIncidentStation, findIncidentTrain, formatDetectedDelay, incidentLine, incidentTypeLabel, summarizeIncidents,
} from '../src/utils/incidents.ts'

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
