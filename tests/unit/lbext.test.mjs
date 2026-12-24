import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
const ctx = {}; vm.createContext(ctx)
vm.runInContext(readFileSync(new URL('../../extension/sync.js', import.meta.url), 'utf8') + '\nthis.T = TMSync', ctx)
vm.runInContext(readFileSync(new URL('../../extension/stops.js', import.meta.url), 'utf8') + '\nthis.S = TMStops', ctx)
const T = ctx.T, S = ctx.S, J = x => JSON.parse(JSON.stringify(x))
const route = { crewMembers: [{ id: 'c', firstName: 'A', lastName: 'B' }], appointments: [{ productTotal: 300, status: 'completed', type: 'residential', latitude: 40.7, longitude: -111.9 }] }
test('B5 routesArray tells "no routes" from "unexpected response"', () => {
  assert.equal(T.routesArray([route]).length, 1)
  assert.equal(T.routesArray({ routes: [route] }).length, 1)
  assert.equal(T.routesArray({ data: [route] }).length, 1)
  assert.deepEqual(J(T.routesArray([])), [])
  assert.equal(T.routesArray({ error: 'not logged in' }), null)
  assert.equal(T.routesArray(null), null); assert.equal(T.routesArray('<html>'), null)
})
test('B5 jobs and stops agree on the same array', () => {
  for (const shape of [[route], { routes: [route] }, { data: [route] }]) {
    const arr = T.routesArray(shape)
    assert.equal(T.stripRoutes(arr).length, 1)
    assert.equal(S.stripStops(arr, '2026-12-01').length, 1)
    assert.equal(T.stripRoutes(shape).length, 1) // stripRoutes still accepts the raw response
  }
  assert.equal(T.stripRoutes(T.routesArray({ error: 'x' }) || []).length, 0)
})
test('per-day storage maps are pruned', () => {
  const out = J(T.pruneByDay({ '2026-10-01': 1, '2026-12-01': 2, '2026-12-16': 3 }, new Date(2026, 11, 16)))
  assert.deepEqual(Object.keys(out), ['2026-12-01', '2026-12-16'])
  assert.deepEqual(J(T.pruneByDay(null)), {})
})
test('manifest: version bumped, only alarms added', () => {
  const m = JSON.parse(readFileSync(new URL('../../extension/manifest.json', import.meta.url), 'utf8'))
  assert.equal(m.version, '1.6.0'); assert.deepEqual(m.permissions, ['storage', 'alarms'])
  assert.equal(T.SYNC_VERSION, 5) // fields did not change: no history re-pull
})
