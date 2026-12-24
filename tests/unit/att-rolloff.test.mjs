import test from 'node:test'
import assert from 'node:assert/strict'
import { attPoints, rolloffDate, isActiveIncident, nextRolloff, ATT_ROLLOFF_DAYS } from '../../src/dayOpsRules.js'
const inc = (date, points, type = 'late') => ({ date, points, type })
test('points roll off 90 days after the incident date', () => {
  assert.equal(ATT_ROLLOFF_DAYS, 90)
  assert.equal(rolloffDate(inc('2026-01-01', 1)), '2026-04-01')
  assert.equal(isActiveIncident(inc('2026-01-01', 1), '2026-03-31'), true)
  assert.equal(isActiveIncident(inc('2026-01-01', 1), '2026-04-01'), false)
  const list = [inc('2026-01-01', 4, 'same_day'), inc('2026-02-10', 2, 'late_30'), inc('2026-03-01', 10, 'ncns')]
  assert.equal(attPoints(list, '2026-03-15'), 16)
  assert.equal(attPoints(list, '2026-04-01'), 12)
  assert.equal(attPoints(list, '2026-06-01'), 0)
})
test('next roll-off sums same-day drops and skips past ones', () => {
  const list = [inc('2026-01-01', 1), inc('2026-01-01', 2), inc('2026-02-01', 4)]
  assert.deepEqual(nextRolloff(list, '2026-02-15'), { date: '2026-04-01', points: 3 })
  assert.deepEqual(nextRolloff(list, '2026-04-01'), { date: '2026-05-02', points: 4 })
  assert.equal(nextRolloff(list, '2026-06-01'), null)
  assert.equal(nextRolloff([], '2026-01-01'), null)
})
test('incidents with no date keep counting', () => {
  assert.equal(attPoints([{ type: 'late', points: 1 }], '2030-01-01'), 1)
  assert.equal(rolloffDate({}), null)
})
