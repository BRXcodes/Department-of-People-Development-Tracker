import test from 'node:test'
import assert from 'node:assert/strict'
import { crewFor, elsewhere, togglePerson, missingEod, crewHistory, MAX_CREW } from '../../src/eodCrewLogic.js'
const dayOf = iso => new Date(Date.parse(iso) - 7 * 3600000).toISOString().slice(0, 10) // fixed UTC-7 for the test
const rows = [
  { day: '2026-12-23', truck_id: 't1', truck_name: 'Truck 1', people: ['Luis', 'Ana'] },
  { day: '2026-12-23', truck_id: 't2', truck_name: 'Truck 2', people: ['Dana'] },
  { day: '2026-12-22', truck_id: 't1', truck_name: 'Truck 1', people: ['Tom'] },
]
test('crewFor and elsewhere', () => {
  assert.equal(crewFor(rows, 't1', '2026-12-23').people.length, 2)
  assert.equal(crewFor(rows, 't9', '2026-12-23'), null)
  assert.deepEqual(elsewhere(rows, 't1', '2026-12-23'), { dana: 'Truck 2' })
})
test('togglePerson adds, removes, caps', () => {
  assert.deepEqual(togglePerson(['A'], 'b'), ['A', 'b'])
  assert.deepEqual(togglePerson(['A', 'B'], 'a'), ['B'])
  const full = ['a', 'b', 'c', 'd']
  assert.equal(MAX_CREW, 4)
  assert.deepEqual(togglePerson(full, 'e'), full)
})
test('missingEod: past day with no report since is missing', () => {
  const m = missingEod(rows, 't1', '2026-12-22T20:00:00Z', '2026-12-24', 9, dayOf)
  assert.deepEqual(m, { day: '2026-12-23', people: ['Luis', 'Ana'] })
})
test('missingEod: a report on or after the crew day clears it (EOD sent next morning)', () => {
  assert.equal(missingEod(rows, 't1', '2026-12-24T12:00:00Z', '2026-12-24', 9, dayOf), null)
  assert.equal(missingEod(rows, 't1', '2026-12-23T23:00:00Z', '2026-12-24', 9, dayOf), null)
})
test("missingEod: today's crew only counts after 6 pm", () => {
  assert.equal(missingEod(rows, 't1', null, '2026-12-23', 14, dayOf), null)
  assert.deepEqual(missingEod(rows, 't1', null, '2026-12-23', 18, dayOf)?.people, ['Luis', 'Ana'])
  assert.equal(missingEod(rows, 't9', null, '2026-12-23', 20, dayOf), null)
  assert.equal(missingEod([{ day: '2026-12-23', truck_id: 't1', people: [] }], 't1', null, '2026-12-24', 9, dayOf), null)
})
test('crewHistory newest first, skips empty', () => {
  assert.deepEqual(crewHistory(rows, 't1').map(r => r.day), ['2026-12-23', '2026-12-22'])
})
