import test from 'node:test'
import assert from 'node:assert/strict'
import { effectivePriority, sortIssues, truckStatus, buildFleet, mergeTasks, fixStats, fixedNoteText, parseCost, fleetDigest, morningCheck, stripFixedLines, inferCategory, findDuplicate } from '../../src/fleetLogic.js'

const NOW = Date.parse('2026-12-20T12:00:00Z')
const ago = d => new Date(NOW - d * 86400000).toISOString()

test('effectivePriority: repeat reports raise one level, boundary at 3', () => {
  assert.deepEqual(effectivePriority({ priority: 'medium', report_count: 2 }, NOW), { priority: 'medium', reason: null })
  assert.deepEqual(effectivePriority({ priority: 'medium', report_count: 3 }, NOW), { priority: 'high', reason: 'Reported 3×' })
  assert.equal(effectivePriority({ priority: 'low', report_count: 5 }, NOW).priority, 'medium')
})
test('effectivePriority: age boundary at 14 days, never urgent', () => {
  assert.equal(effectivePriority({ priority: 'medium', reported_at: ago(13) }, NOW).priority, 'medium')
  assert.deepEqual(effectivePriority({ priority: 'medium', reported_at: ago(14) }, NOW), { priority: 'high', reason: 'Open 14+ days' })
  assert.equal(effectivePriority({ priority: 'high', report_count: 9, reported_at: ago(40) }, NOW).priority, 'high')
  assert.equal(effectivePriority({ priority: 'urgent', report_count: 9 }, NOW).priority, 'urgent')
  assert.equal(effectivePriority({ priority: 'medium' }, NOW).reason, null)
})
test('sort: a 3x medium sorts above a fresh medium; stored priority untouched', () => {
  const a = { id: 'a', name: 'A', priority: 'medium', report_count: 1, reported_at: ago(1) }
  const b = { id: 'b', name: 'B', priority: 'medium', report_count: 3, reported_at: ago(1) }
  assert.deepEqual(sortIssues([a, b], NOW).map(x => x.id), ['b', 'a'])
  assert.equal(b.priority, 'medium')
})
test('truckStatus uses effective priority but down still rules', () => {
  const s = truckStatus([{ priority: 'medium', report_count: 3 }], NOW)
  assert.equal(s.worst, 'high'); assert.equal(s.level, 'attention')
  assert.equal(truckStatus([{ priority: 'low', down: true }], NOW).level, 'urgent')
})
test('mergeTasks keeps completions, other tasks, recent local rows; drops stale deleted rows', () => {
  const prev = [
    { id: 'p1', memberId: 'person' },
    { id: 'k', memberId: 't1', name: 'old', completions: { x: 1 }, reported_at: ago(5) },
    { id: 'gone', memberId: 't1', reported_at: ago(5) },
    { id: 'legacy', memberId: 't1', reported_at: null },
    { id: 'justnow', memberId: 't1', reported_at: new Date(NOW - 5000).toISOString() },
  ]
  const fresh = [
    { id: 'k', member_id: 't1', name: 'new' },
    { id: 'n', member_id: 't2', name: 'brand new' },
    { id: 'other', member_id: 'person' },
  ]
  const out = mergeTasks(prev, fresh, ['t1', 't2'], NOW)
  assert.deepEqual(out.map(t => t.id), ['p1', 'k', 'justnow', 'n'])
  assert.equal(out[1].name, 'new'); assert.deepEqual(out[1].completions, { x: 1 })
  assert.equal(out[3].memberId, 't2'); assert.deepEqual(out[3].completions, {})
})
test('fixStats: 90-day window, avg days ignores null reported_at, repeat categories', () => {
  const f = [
    { name: 'Brakes', category: 'brakes', reported_at: ago(20), resolved_at: ago(10) },
    { name: 'Brake pads', category: 'brakes', reported_at: ago(8), resolved_at: ago(4) },
    { name: 'Tarp', category: 'tarp', reported_at: null, resolved_at: ago(2) },
    { name: 'Old', category: 'tires', reported_at: ago(300), resolved_at: ago(200) },
  ]
  const s = fixStats(f, NOW)
  assert.equal(s.count, 3); assert.equal(s.avgDays, 7); assert.deepEqual(s.repeats, ['brakes'])
  assert.deepEqual(fixStats([], NOW), { count: 0, avgDays: null, repeats: [] })
})
test('fixedNoteText and parseCost', () => {
  assert.equal(fixedNoteText('Pads and rotors', 420), 'Fixed: Pads and rotors, $420')
  assert.equal(fixedNoteText('', null), '')
  assert.equal(fixedNoteText('', 50), 'Fixed: $50')
  assert.equal(parseCost('$1,200.5'), 1200.5); assert.equal(parseCost(''), null); assert.ok(Number.isNaN(parseCost('abc')))
})
test('fleetDigest', () => {
  const trucks = [{ id: 't4', name: 'Truck 4' }, { id: 't9', name: 'Truck 9' }, { id: 't12', name: 'Truck 12' }]
  const tasks = [
    { id: '1', memberId: 't4', name: 'Brakes', priority: 'urgent', down: true, reported_at: ago(2) },
    { id: '2', memberId: 't9', name: 'Engine', priority: 'high', down: true, reported_at: ago(1) },
    { id: '3', memberId: 't12', name: 'Windshield', priority: 'high', reported_at: ago(41) },
  ]
  assert.equal(fleetDigest(buildFleet(trucks, tasks, NOW), NOW).line, "Fleet: 2 trucks can't drive (4, 9). Oldest open: Truck 12 Windshield, 41 days.")
  assert.equal(fleetDigest(buildFleet(trucks, [], NOW), NOW).line, '')
})
test('morningCheck: down once only, loaded, low gas, stale', () => {
  const trucks = [{ id: 'a', name: 'Truck 1' }, { id: 'b', name: 'Truck 2' }, { id: 'c', name: 'Truck 3' }, { id: 'd', name: 'Truck 4' }]
  const tasks = [
    { id: '1', memberId: 'a', name: 'No start', priority: 'high', down: true, reported_at: ago(1) },
    { id: '2', memberId: 'b', name: 'Brakes', priority: 'urgent', reported_at: ago(40) },
  ]
  const eod = {
    a: { submitted_at: new Date(NOW - 3600000).toISOString(), load: 'full', gas: '1/4' },
    c: { submitted_at: new Date(NOW - 3600000).toISOString(), load: 'partial', gas: '1/2' },
    d: { submitted_at: new Date(NOW - 50 * 3600000).toISOString(), load: 'full', gas: '1/4' },
  }
  const m = morningCheck(trucks, tasks, eod, NOW)
  assert.deepEqual(m.down.map(x => x.truck.id), ['a']); assert.deepEqual(m.down[0].issues, ['No start'])
  assert.deepEqual(m.urgent.map(x => x.truck.id), ['b'])
  assert.deepEqual(m.loaded.map(x => x.truck.id), ['c'])
  assert.deepEqual(m.lowGas.map(x => x.truck.id), ['c'])
  assert.deepEqual(m.stale.map(x => x.truck.id), ['b'])
  assert.equal(m.clear, false)
  assert.equal(morningCheck(trucks, [], {}, NOW).clear, true)
})
test('category guess and duplicates still work', () => {
  assert.equal(inferCategory({ name: 'Brake light out' }), 'lights')
  assert.equal(inferCategory({ name: 'Squeaky brakes' }), 'brakes')
  assert.equal(inferCategory({ name: 'Misfire', description: 'dash light on' }), 'engine')
  assert.equal(inferCategory({ name: '???' }), 'other')
  const tasks = [{ id: 'x', memberId: 't', name: 'Tarp', category: 'tarp' }, { id: 'y', memberId: 't', name: 'Tarp', resolved_at: 'z' }]
  assert.equal(findDuplicate('t', 'tarp', tasks).id, 'x')
  assert.equal(findDuplicate('t', 'other', tasks), null)
})
test('stripFixedLines', () => {
  assert.equal(stripFixedLines('Left side\nFixed: Pads, $420'), 'Left side')
  assert.equal(stripFixedLines(null), '')
})
