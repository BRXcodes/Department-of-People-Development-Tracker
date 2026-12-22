import test from 'node:test'
import assert from 'node:assert/strict'
import { buildToday, crewDay } from '../../src/hqToday.js'

const NOW = Date.parse('2026-12-16T15:00:00')
const hoursAgo = h => new Date(NOW - h * 3600000).toISOString()
const trucks = [{ id: 't4', name: 'Truck 4' }, { id: 't9', name: 'Truck 9' }, { id: 't17', name: 'Truck 17' }, { id: 't22', name: 'Truck 22' }]
const rep = (truck_id, h, extra = {}) => ({ truck_id, submitted_at: hoursAgo(h), load: 'mt', dump: null, gas: 'full', photos: [], ...extra })
const tile = (tiles, key) => tiles.find(t => t.key === key)

test('trucks down tile lists numbers, red', () => {
  const tasks = [{ memberId: 't17', down: true, name: 'Brakes' }, { memberId: 't22', down: true, name: 'Tire' }, { memberId: 't4', down: false }]
  const t = tile(buildToday({ trucks, tasks, now: NOW }), 'down')
  assert.equal(t.tone, 'red'); assert.equal(t.big, '2 down'); assert.equal(t.sub, 'T17, T22')
  assert.equal(tile(buildToday({ trucks, tasks: [], now: NOW }), 'down').tone, 'green')
})
test('EOD missing only for trucks with recent history, not down, nothing since yesterday', () => {
  const reports = [rep('t4', 30), rep('t9', 80), rep('t17', 80)] // t22 never reported = spare
  const tasks = [{ memberId: 't17', down: true }]
  const t = tile(buildToday({ trucks, tasks, reports, updates: [], now: NOW }), 'eod')
  assert.equal(t.big, '1 no EOD'); assert.match(t.sub, /T9/); assert.doesNotMatch(t.sub, /T17|T22/)
  assert.equal(t.tone, 'yellow')
})
test('a manager update newer than the report counts as an update', () => {
  const reports = [rep('t9', 80)]
  const updates = [{ truck_id: 't9', load: 'mt', dump: null, updated_at: hoursAgo(2) }]
  assert.equal(tile(buildToday({ trucks, reports, updates, now: NOW }), 'eod').tone, 'green')
})
test('loaded returns: full with no dump, or partial; never red', () => {
  const reports = [rep('t4', 20, { load: 'full', dump: null }), rep('t9', 20, { load: 'full', dump: 'republic' }), rep('t17', 20, { load: 'partial' })]
  const t = tile(buildToday({ trucks, reports, updates: [], now: NOW }), 'loaded')
  assert.equal(t.big, '2 loaded'); assert.equal(t.tone, 'blue'); assert.equal(t.sub, 'T4, T17')
})
test('tiles for data that did not load are left out', () => {
  const keys = buildToday({ trucks, now: NOW }).map(t => t.key)
  assert.deepEqual(keys, ['down'])
})
test('crew tile: no schedule, and schedule with plan', () => {
  assert.equal(tile(buildToday({ trucks, reports: [], day: { slc: null, schedule: [], saved: null }, dayDate: '2026-12-16', now: NOW }), 'crew').sub, 'No schedule imported')
  const slc = { week_start: '2026-12-14', data: [{ name: 'Ann A', shifts: ['AM', 'AM', 'AM', 'AM', 'AM', '', ''] }, { name: 'Bo B', shifts: ['', '', '', '', '', '', ''] }] }
  const c = tile(buildToday({ trucks, reports: [], day: { slc, schedule: [{ scenario: '3.1' }], saved: { day: '2026-12-16' } }, dayDate: '2026-12-16', now: NOW }), 'crew')
  assert.equal(c.big, '1 working'); assert.match(c.sub, /1 off/); assert.match(c.sub, /saved/); assert.equal(c.tone, 'green')
})
test('crewDay switches to tomorrow after 2 pm', () => {
  assert.equal(crewDay(new Date(2026, 11, 16, 9)).showTomorrow, false)
  const d = crewDay(new Date(2026, 11, 16, 15))
  assert.equal(d.showTomorrow, true); assert.equal(d.tomorrow, '2026-12-17')
})
