import test from 'node:test'
import assert from 'node:assert/strict'
import { activeRows, softRemove, resetSoftDeleteProbe, isRemovedAtError } from '../../src/softDelete.js'
const missing = { message: 'column members.removed_at does not exist' }
test('activeRows: filtered query works when the column exists', async () => {
  resetSoftDeleteProbe(); const calls = []
  const r = await activeRows('members', async f => { calls.push(f); return { data: [1], error: null } })
  assert.deepEqual(calls, [true]); assert.deepEqual(r.data, [1])
})
test('activeRows: falls back without the filter when removed_at is missing, and remembers it', async () => {
  resetSoftDeleteProbe(); const calls = []
  const make = async f => { calls.push(f); return f ? { data: null, error: missing } : { data: [2], error: null } }
  assert.deepEqual((await activeRows('members', make)).data, [2])
  assert.deepEqual((await activeRows('members', make)).data, [2])
  assert.deepEqual(calls, [true, false, false])
})
test('activeRows: other errors are returned, not retried', async () => {
  resetSoftDeleteProbe(); let n = 0
  const r = await activeRows('members', async () => { n++; return { data: null, error: { message: 'network down' } } })
  assert.equal(n, 1); assert.equal(r.error.message, 'network down')
})
const fakeSb = ({ updateErr }) => { const log = []; return { log, from: t => ({
  update: p => ({ in: async (c, ids) => { log.push(['update', t, p, ids]); return { error: updateErr } } }),
  delete: () => ({ in: async (c, ids) => { log.push(['delete', t, ids]); return { error: null } } }) }) } }
test('softRemove: sets removed_at, else deletes when the column is missing', async () => {
  resetSoftDeleteProbe()
  const a = fakeSb({ updateErr: null })
  assert.deepEqual(await softRemove(a, 'members', ['x'], 'T'), { error: null, soft: true })
  assert.deepEqual(a.log[0].slice(0, 3), ['update', 'members', { removed_at: 'T' }])
  resetSoftDeleteProbe()
  const b = fakeSb({ updateErr: missing })
  assert.deepEqual(await softRemove(b, 'members', ['x']), { error: null, soft: false })
  assert.equal(b.log[1][0], 'delete')
})
test('isRemovedAtError', () => { assert.ok(isRemovedAtError(missing)); assert.ok(!isRemovedAtError({ message: 'x' })); assert.ok(!isRemovedAtError(null)) })
