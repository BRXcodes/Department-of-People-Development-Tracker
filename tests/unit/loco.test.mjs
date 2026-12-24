import test from 'node:test'
import assert from 'node:assert/strict'
import { statusPatch } from '../../src/locoLogic.js'
const now = new Date(2026, 11, 20, 10, 0)
test('statusPatch stamps only real visits', () => {
  assert.deepEqual(statusPatch({}, 'not_home', now), { status: 'not_home' })
  assert.deepEqual(statusPatch({}, 'rescheduled', now), { status: 'rescheduled' })
  assert.equal(statusPatch({}, 'visited', now).visited_at, now.toISOString())
  assert.equal(statusPatch({ visited_at: 'x' }, 'closed', now).visited_at, undefined)
})
