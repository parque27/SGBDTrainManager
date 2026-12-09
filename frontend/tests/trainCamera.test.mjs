import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTrainCamera } from '../src/components/map/trainCamera.ts'

function mapCamera() {
  let moveEnd
  const map = {
    calls: [],
    moving: false,
    zooming: false,
    getCenter: () => ({ lng: 2, lat: 41 }),
    isZooming: () => map.zooming,
    isMoving: () => map.moving,
    on: (type, finish) => { if (type === 'moveend') moveEnd = finish },
    off: (type, finish) => { if (type === 'moveend' && finish === moveEnd) moveEnd = undefined },
    jumpTo: (options) => map.calls.push(['jump', options]),
    easeTo(options, event) {
      map.moving = true
      map.calls.push(['ease', options, event])
    },
    stop() {
      map.calls.push(['stop'])
      map.end({ trainFollow: true })
    },
    end(event = {}) {
      map.moving = false
      moveEnd?.(event)
    },
  }
  return { map, camera: createTrainCamera(map) }
}

test('recurrent camera changes ease toward the verified coordinates without changing zoom or orientation', () => {
  const { map, camera } = mapCamera()
  camera.sync([2.1, 41.2], true, false)
  camera.sync([2.2, 41.3], true, false)
  assert.deepEqual(map.calls, [
    ['ease', { center: [2.1, 41.2], duration: 500, easeId: 'ocemt-train-follow' }, { trainFollow: true }],
    ['ease', { center: [2.2, 41.3], duration: 500, easeId: 'ocemt-train-follow' }, { trainFollow: true }],
  ])
  map.end({ trainFollow: true })
  camera.cancel()
  assert.equal(map.calls.length, 2)
})

test('manual centering stays immediate and cancels an active follow ease', () => {
  const { map, camera } = mapCamera()
  camera.sync([2.1, 41.2], true, false)
  camera.sync([2.2, 41.3], false, true)
  assert.deepEqual(map.calls.slice(1), [['stop'], ['jump', { center: [2.2, 41.3] }]])
})

test('follow waits for manual zoom and pan and avoids new movement at the same center', () => {
  const { map, camera } = mapCamera()
  map.zooming = true
  assert.equal(camera.sync([2.1, 41.2], true, false), false)
  assert.equal(camera.sync([2.1, 41.2], false, true), false)
  map.zooming = false
  map.moving = true
  assert.equal(camera.sync([2.1, 41.2], true, false), false)
  map.moving = false
  assert.equal(camera.sync([2.1, 41.2], false, false), false)
  assert.equal(camera.sync([2, 41], true, false), true)
  assert.deepEqual(map.calls, [])
})

test('invalidation stops only the follow transition, including when a newer position equals the current center', () => {
  const { map, camera } = mapCamera()
  camera.sync([2.1, 41.2], true, false)
  camera.sync([2, 41], true, false)
  assert.deepEqual(map.calls.map(([kind]) => kind), ['ease', 'stop'])
  map.moving = true
  camera.cancel()
  assert.equal(map.moving, true)
  map.end()
  camera.sync([2.1, 41.2], true, false)
  camera.dispose()
  assert.deepEqual(map.calls.map(([kind]) => kind), ['ease', 'stop', 'ease', 'stop'])
})
