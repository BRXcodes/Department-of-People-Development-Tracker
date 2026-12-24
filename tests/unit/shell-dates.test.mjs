import test from 'node:test'
import assert from 'node:assert/strict'
import { denverToday, denverDayOf, addDays, diffDays, mondayOf, dowOf, msUntilDenverMidnight } from '../../src/dates.js'

test('denverToday uses Denver calendar, not UTC', () => {
  // 2026-12-22 03:00 UTC is still Dec 21 at 8pm in Denver (MST)
  assert.equal(denverToday(new Date('2026-12-22T03:00:00Z')), '2026-12-21')
  assert.equal(denverToday(new Date('2026-12-22T07:30:00Z')), '2026-12-22')
})
test('denverDayOf handles summer time and bad input', () => {
  assert.equal(denverDayOf('2026-07-01T05:59:00Z'), '2026-06-30')
  assert.equal(denverDayOf('2026-07-01T06:00:00Z'), '2026-07-01')
  assert.equal(denverDayOf('nope'), '')
})
test('addDays and diffDays are DST safe', () => {
  assert.equal(addDays('2026-03-07', 1), '2026-03-08')
  assert.equal(addDays('2026-03-08', 1), '2026-03-09')
  assert.equal(addDays('2026-10-31', 2), '2026-11-02')
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(diffDays('2026-03-01', '2026-03-15'), 14)
  assert.equal(diffDays('2026-10-25', '2026-11-02'), 8)
  assert.equal(diffDays('2026-12-22', '2026-12-20'), -2)
})
test('mondayOf', () => {
  assert.equal(mondayOf('2026-12-21'), '2026-12-21') // Monday
  assert.equal(mondayOf('2026-12-27'), '2026-12-21') // Sunday goes back
  assert.equal(mondayOf('2026-12-23'), '2026-12-21')
  assert.equal(dowOf('2026-12-22'), 2)
})
test('msUntilDenverMidnight', () => {
  // 23:59:30 Denver on Dec 21 = 06:59:30 UTC Dec 22
  const ms = msUntilDenverMidnight(new Date('2026-12-22T06:59:30Z'))
  assert.ok(ms > 29000 && ms < 31000, String(ms))
  assert.ok(msUntilDenverMidnight(new Date('2026-12-22T07:00:00Z')) > 86000000)
})
