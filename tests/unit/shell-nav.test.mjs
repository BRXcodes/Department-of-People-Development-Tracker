import test from 'node:test'
import assert from 'node:assert/strict'
import { parseHash, buildHash, resolveRoute, allowedViews, defaultView, PALETTE_TABS, MANAGER_VIEWS } from '../../src/nav.js'

const op = {}, mgr = { isManager: true }, fleet = { isManager: true, fleetOnly: true }, eng = { isEngine: true }

test('parseHash / buildHash round trip', () => {
  assert.deepEqual(parseHash('#/eod'), { view: 'eod', profileId: null })
  assert.deepEqual(parseHash('#/hq/profile/a%20b'), { view: 'hq', profileId: 'a b' })
  assert.equal(buildHash({ view: 'hq', profileId: 'a b' }), '#/hq/profile/a%20b')
  assert.equal(buildHash({ view: 'slc' }), '#/slc')
})
test('legacy hashes and junk', () => {
  assert.equal(parseHash('#eod=17').view, 'eod')
  assert.equal(parseHash('#eod=17').legacy, 'eod')
  assert.equal(parseHash('#truck=4').view, 'dashboard')
  assert.equal(parseHash(''), null)
  assert.equal(parseHash('#/'), null)
  assert.equal(parseHash('#/<script>'), null)
})
test('operators cannot reach manager views', () => {
  for (const v of ['hq', 'pd', 'dashboard', 'safety', 'shop', 'engine']) assert.equal(resolveRoute({ view: v }, op).view, 'eod')
  for (const v of ['eod', 'leaderboard', 'attendance', 'gauntlet', 'feedback']) assert.equal(resolveRoute({ view: v }, op).view, v)
})
test('profile only for full managers', () => {
  assert.equal(resolveRoute({ view: 'hq', profileId: 'x' }, mgr).profileId, 'x')
  assert.equal(resolveRoute({ view: 'hq', profileId: 'x' }, op).view, 'eod')
  assert.equal(resolveRoute({ view: 'hq', profileId: 'x' }, fleet).view, 'dashboard')
})
test('fleet-only stays in fleet', () => {
  assert.equal(resolveRoute({ view: 'hq' }, fleet).view, 'dashboard')
  assert.equal(resolveRoute({ view: 'safety' }, fleet).view, 'safety')
  assert.equal(defaultView(fleet), 'dashboard')
})
test('engine view needs the engine flag', () => {
  assert.equal(resolveRoute({ view: 'engine' }, mgr).view, 'eod')
  assert.equal(resolveRoute({ view: 'engine' }, { isManager: true, isEngine: true }).view, 'engine')
  assert.ok(allowedViews(eng).includes('engine'))
  assert.equal(resolveRoute({ view: 'hq' }, eng).view, 'eod')
})
test('manager can open every manager view', () => {
  for (const v of MANAGER_VIEWS) assert.equal(resolveRoute({ view: v }, mgr).view, v)
})
test('palette tabs are all real manager views', () => {
  for (const t of PALETTE_TABS) assert.ok(MANAGER_VIEWS.includes(t.view), t.view)
})
test('managers land on End of Day', () => {
  assert.equal(defaultView(mgr), 'eod')
  assert.equal(resolveRoute(null, mgr).view, 'eod')
  assert.equal(resolveRoute({ view: 'hq' }, mgr).view, 'hq')
})
