import test from 'node:test'
import assert from 'node:assert/strict'
import * as E from '../../src/eodLogic.js'

const now = Date.parse('2026-12-16T14:00:00Z')
const T = (n, id = 't' + n) => ({ id, name: `Truck ${n}` })
const st = (load, dump, at = '2026-12-16T12:00:00Z') => ({ load, dump, at, source: 'eod' })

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

test('reportFlags gas and partial text', () => {
  const f = E.reportFlags({ gas: '1/4', gas_note: 'late', load: 'partial', submitted_at: '2026-12-16T12:00:00Z', photos: [] }, now)
  assert.equal(f[0].text, '1/4 tank: late')
  assert.equal(f[1].text, 'Partial: check the pile photo')
})
