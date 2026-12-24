import test from 'node:test'
import assert from 'node:assert/strict'
import { parseSchedule, splitCsvLine, isMaintenanceShift, dayColumn, shiftsLeft, pickWeek } from '../../src/slcLogic.js'

const CSV = 'Name,Monday,Tuesday,Wednesday,Thursday,Friday,Saturday,Sunday,Hours\r\n' +
  'Zed Last,Morning Crew,Select Shift,Truck Maitenence,Select Shift,Select Shift,Select Shift,Select Shift,8\r\n' +
  '"Smith, John",Select Shift,First Shift Ops,2nd shift ops,Morning lead,Truck Maitenence,,Sunday Crew,42.5\r\n' +
  'All,1,2,3,4,5,6,7,8\r\n' +
  'short,line\r\n'
test('parseSchedule: quoted comma name, CRLF, header, All row, skipped line', () => {
  const rows = parseSchedule(CSV)
  assert.deepEqual(rows.map(r => r.name), ['Smith, John', 'Zed Last'])
  assert.equal(rows[0].shifts.filter(Boolean).length, 5 + 1 - 1 + 0) // Tue, Wed, Thu, Fri, Sun
  assert.equal(rows[0].shifts[5], null); assert.equal(rows[0].hours, 42.5)
  assert.equal(rows[1].shifts[2], 'Truck Maitenence')
  assert.equal(rows.length, 2) // header, All row and the short line are skipped
})
test('parseSchedule: row with quoted comma has 7 shifts', () => {
  const rows = parseSchedule('"Smith, John",Select Shift,A,B,C,D,E,F,10')
  assert.equal(rows[0].shifts.length, 7); assert.equal(rows[0].shifts[1], 'A')
})
test('splitCsvLine quotes', () => assert.deepEqual(splitCsvLine('a,"b ""x"", c", d'), ['a', 'b "x", c', 'd']))
test('isMaintenanceShift loose', () => {
  for (const s of ['Truck Maitenence', 'Truck Maintenance', 'truck maint']) assert.ok(isMaintenanceShift(s))
  assert.ok(!isMaintenanceShift('Morning Crew')); assert.ok(!isMaintenanceShift(null))
})
const rows = parseSchedule(CSV)
test('dayColumn', () => {
  assert.equal(dayColumn('2026-12-14', new Date(2026, 11, 14)), 0)
  assert.equal(dayColumn('2026-12-14', new Date(2026, 11, 20)), 6)
  assert.equal(dayColumn('2026-12-14', new Date(2026, 11, 21)), null)
})
test('shiftsLeft counts today onward', () => {
  const r = rows[0] // Tue, Wed, Thu, Fri, Sun
  assert.equal(shiftsLeft(r, '2026-12-14', new Date(2026, 11, 14)), 5)
  assert.equal(shiftsLeft(r, '2026-12-14', new Date(2026, 11, 18)), 2) // Fri, Sun
  assert.equal(shiftsLeft(r, '2026-12-14', new Date(2026, 11, 25)), 0)
  assert.equal(shiftsLeft(r, '2026-12-21', new Date(2026, 11, 18)), 5)
})
test('pickWeek prefers the week containing today, else newest week_start', () => {
  const list = [{ id: 1, week_start: '2026-12-07', created_at: '2026-12-30' }, { id: 2, week_start: '2026-12-14', created_at: '2026-12-01' }, { id: 3, week_start: '2026-12-21', created_at: '2026-12-02' }]
  assert.equal(pickWeek(list, new Date(2026, 11, 16)).id, 2)
  assert.equal(pickWeek(list, new Date(2027, 0, 20)).id, 3)
  assert.equal(pickWeek([], new Date()), null)
})