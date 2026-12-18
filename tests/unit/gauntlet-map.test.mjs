import test from 'node:test'
import assert from 'node:assert/strict'
import { project, ringOffset, MAP_W, MAP_H } from '../../src/gauntlet/mapLogic.js'
import { CITY_COORDS } from '../../src/gauntlet/index.js'

test('every city projects inside the map and north is up', () => {
  for (const c of Object.keys(CITY_COORDS)) {
    const [x, y] = project(c)
    assert.ok(x >= 0 && x <= MAP_W && y >= 0 && y <= MAP_H, c)
  }
  assert.ok(project('Ogden')[1] < project('Provo')[1])
  assert.ok(project('Tooele')[0] < project('Heber City')[0])
  assert.equal(project('Nowhere'), null)
})
test('ring offsets are zero for one marker and distinct for several', () => {
  assert.deepEqual(ringOffset(0, 1), [0, 0])
  assert.notDeepEqual(ringOffset(0, 3), ringOffset(1, 3))
})
