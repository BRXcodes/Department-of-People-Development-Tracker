import test from 'node:test'
import assert from 'node:assert/strict'
import { statusPatch, dueState, sortFollowUp, counts } from '../../src/locoLogic.js'
const now = new Date(2026, 11, 20, 10, 0)
const at = (d, h = 9) => new Date(2026, 11, d, h).toISOString()
test('statusPatch stamps only real visits', () => {
  assert.deepEqual(statusPatch({}, 'not_home', now), { status: 'not_home' })
  assert.deepEqual(statusPatch({}, 'rescheduled', now), { status: 'rescheduled' })
  assert.equal(statusPatch({}, 'visited', now).visited_at, now.toISOString())
  assert.equal(statusPatch({ visited_at: 'x' }, 'closed', now).visited_at, undefined)
})
test('dueState', () => {
  assert.equal(dueState({ status: 'scheduled', appointment_at: at(19, 17) }, now), 'overdue')
  assert.equal(dueState({ status: 'rescheduled', appointment_at: at(18) }, now), 'overdue')
  assert.equal(dueState({ status: 'scheduled', appointment_at: at(20, 8) }, now), 'today')
  assert.equal(dueState({ status: 'scheduled', appointment_at: at(21) }, now), null)
  assert.equal(dueState({ status: 'visited', appointment_at: at(1) }, now), null)
  assert.equal(dueState({ status: 'scheduled', appointment_at: null }, now), null)
})
test('sortFollowUp and counts', () => {
  const o = [
    { id: 'f', status: 'scheduled', appointment_at: at(25) }, { id: 'n', status: 'scheduled', appointment_at: null },
    { id: 't', status: 'scheduled', appointment_at: at(20) }, { id: 'o', status: 'not_home', appointment_at: at(15) },
    { id: 'v', status: 'visited', appointment_at: at(1) },
  ]
  assert.deepEqual(sortFollowUp(o, now).map(x => x.id), ['o', 't', 'v', 'f', 'n'])
  assert.deepEqual(counts(o, now), { open: 4, today: 1, overdue: 1 })
})
