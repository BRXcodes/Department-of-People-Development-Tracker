import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeTasks, inferCategory, findDuplicate } from '../../src/fleetLogic.js'

const NOW = Date.parse('2026-12-20T12:00:00Z')
const ago = d => new Date(NOW - d * 86400000).toISOString()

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
test('category guess and duplicates still work', () => {
  assert.equal(inferCategory({ name: 'Brake light out' }), 'lights')
  assert.equal(inferCategory({ name: 'Squeaky brakes' }), 'brakes')
  assert.equal(inferCategory({ name: 'Misfire', description: 'dash light on' }), 'engine')
  assert.equal(inferCategory({ name: '???' }), 'other')
  const tasks = [{ id: 'x', memberId: 't', name: 'Tarp', category: 'tarp' }, { id: 'y', memberId: 't', name: 'Tarp', resolved_at: 'z' }]
  assert.equal(findDuplicate('t', 'tarp', tasks).id, 'x')
  assert.equal(findDuplicate('t', 'other', tasks), null)
})