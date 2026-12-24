import test from 'node:test'
import assert from 'node:assert/strict'
import * as L from '../../src/hqLogic.js'
import * as B from '../../src/lbLogic.js'
const job = (s, p, c, extra = {}) => ({ p, st: p, m: {}, t: 'residential', s, c, ...extra })
test('B1 isCompletedJob uses real ops status strings', () => {
  for (const s of ['Completed', 'completed', 'COMPLETED']) assert.equal(L.isCompletedJob({ s }), true, s)
  for (const s of ['Incomplete', 'incomplete', 'Not complete', 'cannot_complete', 'Cannot Complete', 'scheduled', 'cancelled', null, undefined, '']) assert.equal(L.isCompletedJob({ s }), false, String(s))
  assert.equal(L.isCompletedJob(null), false)
})
test('B2 merged person keeps jobs credited to every ops id', () => {
  const A = { id: 'A', n: 'Stormy Silva1' }, Bc = { id: 'B', n: 'Stormy Silva2' }
  const days = [{ day: '2026-12-02', jobs: [job('completed', 500, [A]), job('completed', 600, [A]), job('completed', 700, [Bc])] }]
  const idx = L.routePriceIndex(days)
  const mk = (id, last, jobs) => ({ serviceResourceId: id, firstName: 'Stormy', lastName: last, jobCount: jobs, residentialJobCount: jobs, resAjs: 600, rank: 1 })
  const rows = L.mergeLeaderEntries([mk('A', 'Silva1', 2), mk('B', 'Silva2', 1), mk('C', 'Other', 4)]).map(L.leaderRow)
  const me = rows.find(r => r.name === 'Stormy Silva')
  assert.deepEqual([...me.ids].sort(), ['A', 'B'])
  assert.equal(L.pricesForRow(idx, me).length, 3)
  // id-only match (name differs) still finds both ids, no duplicates
  assert.equal(L.pricesForRow(idx, { key: 'A', ids: ['A', 'B'], name: 'Someone Else' }).length, 3)
  // a job with both ids on the crew is counted once
  const both = L.routePriceIndex([{ day: 'd', jobs: [job('completed', 500, [A, Bc])] }])
  assert.equal(L.pricesForRow(both, { key: 'A', ids: ['A', 'B'], name: 'Stormy Silva' }).length, 1)
  // unmerged single row: ids is its own id
  assert.deepEqual(L.leaderRow(mk('Z', 'Zed', 1)).ids, ['Z'])
})
test('B3 empty this_month carries over last month only when asked', () => {
  const empty = { period: 'this_month', period_date: '2026-12-01', entries: [] }
  const zero = { entries: [{ jobCount: 0 }, { jobCount: 0 }] }
  const last = { period: 'last_month', period_date: '2026-11-30', entries: [{ jobCount: 9 }] }
  assert.equal(B.snapshotIsEmpty(empty), true); assert.equal(B.snapshotIsEmpty(zero), true); assert.equal(B.snapshotIsEmpty(last), false); assert.equal(B.snapshotIsEmpty(null), true)
  assert.deepEqual(B.pickThisMonth(empty, last, true), { snapshot: last, carriedOver: 'last_month' })
  assert.deepEqual(B.pickThisMonth(empty, last, false), { snapshot: empty, carriedOver: null }) // HQ / Profile unchanged
  assert.equal(B.pickThisMonth(last, last, true).carriedOver, null)
  assert.equal(B.pickThisMonth(empty, { entries: [] }, true).snapshot, empty)
  assert.equal(B.monthLabel('2026-11-30'), 'November 2026')
  assert.equal(B.monthLabel(null), '')
  assert.equal(B.lastMonthEnd(new Date(2026, 11, 1)), '2026-11-30')
})
test('B4 last month fallback is flagged', () => {
  const x = { period_date: '2026-11-30' }, old = { period_date: '2026-10-31' }
  assert.deepEqual(B.pickLastMonth(x, old, '2026-11-30'), { snapshot: x, fallback: false, expectedDate: '2026-11-30' })
  assert.equal(B.pickLastMonth(null, old, '2026-11-30').fallback, true)
  assert.equal(B.pickLastMonth(null, null, '2026-11-30').fallback, false)
})