import test from 'node:test'
import assert from 'node:assert/strict'
import * as E from '../../src/eodLogic.js'

const now = Date.parse('2026-12-16T14:00:00Z')
const T = (n, id = 't' + n) => ({ id, name: `Truck ${n}` })
const st = (load, dump, at = '2026-12-16T12:00:00Z') => ({ load, dump, at, source: 'eod' })
const row = (n, o = {}) => ({ truck: T(n), r: null, st: null, fresh: false, down: null, ...o })

test('isFreshStatus: report-only, update-only, stale report with fresh update', () => {
  assert.equal(E.isFreshStatus(null, now), false)
  assert.equal(E.isFreshStatus(st('mt', null, '2026-12-16T00:00:00Z'), now), true)
  assert.equal(E.isFreshStatus(st('mt', null, '2026-12-14T00:00:00Z'), now), false)
  const s = E.currentStatus({ load: 'full', dump: 'republic', submitted_at: '2026-12-10T00:00:00Z' }, { load: 'mt', dump: null, updated_at: '2026-12-16T12:00:00Z', updated_by: 'Bo' })
  assert.equal(E.isFreshStatus(s, now), true)
  assert.equal(s.source, 'update')
})

test('yardStatus picks newest of report and update per truck', () => {
  const y = E.yardStatus(
    [{ truck_id: 't1', load: 'full', dump: 'republic', submitted_at: '2026-12-15T23:00:00Z', submitted_by: 'A' }],
    [{ truck_id: 't1', load: 'mt', dump: null, updated_at: '2026-12-16T10:00:00Z', updated_by: 'M' }],
    ['t1', 't2'])
  assert.equal(y.byTruck.t1.load, 'mt')
  assert.equal(y.byTruck.t2, null)
})

test('dumpRun groups by site, skips MT, down, and no status', () => {
  const run = E.dumpRun([
    row(4, { st: st('full', 'republic') }), row(7, { st: st('partial', 'republic') }), row(9, { st: st('full', 'transfer') }),
    row(2, { st: st('mt', null) }), row(3), row(5, { st: st('full', 'ortiz'), down: [{}] }),
  ])
  assert.deepEqual(run.map(o => o.key), ['republic', 'transfer'])
  assert.deepEqual(run[0], { key: 'republic', label: 'Republic', trucks: ['4', '7'], full: 1, partial: 1 })
})

test('buildDumped is an MT update with dump null', () => {
  const u = E.buildDumped(T(4), ' Sam ', 'u1', 'Republic')
  assert.equal(u.load, 'mt'); assert.equal(u.dump, null); assert.equal(u.updated_by, 'Sam')
  assert.equal(u.note, 'Dumped (was Republic)')
})

test('previousFact and buildRestore undo without deleting', () => {
  const reports = [{ truck_id: 't1', load: 'full', dump: 'republic', submitted_at: '2026-12-15T22:00:00Z', submitted_by: 'A' },
    { truck_id: 't1', load: 'mt', dump: null, submitted_at: '2026-12-15T23:00:00Z', submitted_by: 'B' }]
  const prev = E.previousFact(reports, [], 't1')
  assert.equal(prev.load, 'full')
  const u = E.buildRestore(T(1), prev, 'Sam', 'x', 'Undid')
  assert.deepEqual([u.load, u.dump], ['full', 'republic'])
  assert.equal(E.buildRestore(T(1), { load: 'mt', dump: 'republic' }, 'S', 'x').dump, null)
  assert.equal(E.previousFact(reports.slice(0, 1), [], 't1'), null)
  assert.equal(E.buildRestore(T(1), null, 'S', 'x'), null)
})

test('matchesFilter gas, photo, stale', () => {
  const r = { gas: '1/4', submitted_at: '2026-12-16T12:00:00Z', photos: [{ taken_at: '2026-12-14T00:00:00Z' }] }
  assert.equal(E.matchesFilter('gas', st('mt'), true, null, r, now), true)
  assert.equal(E.matchesFilter('photo', st('mt'), true, null, r, now), true)
  assert.equal(E.matchesFilter('gas', st('mt'), true, null, null, now), false)
  assert.equal(E.matchesFilter('gas', st('mt'), true, [{}], r, now), false)
  assert.equal(E.matchesFilter('stale', null, false, null, null, now), true)
  assert.equal(E.matchesFilter('stale', st('mt'), true, null, r, now), false)
})

test('morningBrief items', () => {
  const r = { gas: '1/2', gas_note: 'x', submitted_at: '2026-12-16T12:00:00Z', photos: [{ taken_at: '2026-12-14T00:00:00Z' }] }
  const rows = [
    row(1, { down: [{}] }),
    row(2, { r, st: st('partial', 'transfer'), fresh: true }),
    row(3, { st: st('partial', 'transfer'), fresh: true }),
    row(4),
  ]
  const items = E.morningBrief(rows, now)
  assert.deepEqual(items.map(i => i.key), ['down', 'gas', 'photos', 'missing', 'combine-transfer'])
  assert.equal(items[0].text, "1 can't drive: 1")
  assert.equal(items[4].text, 'Partials at Transfer: 2, 3 could combine')
  assert.deepEqual(E.morningBrief([row(2, { st: st('mt', null), fresh: true })], now), [])
})

test('reportFlags gas and partial text', () => {
  const f = E.reportFlags({ gas: '1/4', gas_note: 'late', load: 'partial', submitted_at: '2026-12-16T12:00:00Z', photos: [] }, now)
  assert.equal(f[0].text, '1/4 tank: late')
  assert.equal(f[1].text, 'Partial: check the pile photo')
})

test('GAS_REASONS are non-empty strings', () => {
  assert.ok(E.GAS_REASONS.length >= 4 && E.GAS_REASONS.every(x => x.trim()))
})
