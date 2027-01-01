import test from 'node:test'
import assert from 'node:assert/strict'
import * as F from '../../src/fuelLogic.js'

test('pricePerGal divides and rounds to cents', () => {
  assert.equal(F.pricePerGal(26.81, 9.612), 2.79)
  assert.equal(F.pricePerGal(0, 5), null)
  assert.equal(F.pricePerGal(5, 0), null)
  assert.equal(F.pricePerGal(null, 5), null)
})

test('plausible rejects out-of-range or garbled reads', () => {
  assert.equal(F.plausible(26.81, 9.612), true)   // the real example photo
  assert.equal(F.plausible(3, 9.612), false)       // total too low
  assert.equal(F.plausible(26.81, 0.2), false)     // gallons too low -> price/gal would be insane
  assert.equal(F.plausible(26.81, 70), false)      // gallons too high for one tank
  assert.equal(F.plausible(null, 9.612), false)
})

test('buildFuelLog takes the crew-entered numbers and starts unapproved', () => {
  const row = F.buildFuelLog({ id: 'f1', truckId: 't1', truckName: 'Truck 1', day: '2026-12-26', total: 26.81, gallons: 9.612, photoPath: 'fuel/x.jpg', loggedBy: 'Luis' })
  assert.equal(row.approved, false)
  assert.equal(row.total, 26.81); assert.equal(row.gallons, 9.61); assert.equal(row.price_per_gal, 2.79)
  assert.equal(row.entered_total, 26.81); assert.equal(row.source, 'crew')
  // Strings off a text input are accepted and coerced.
  const strRow = F.buildFuelLog({ id: 'f2', truckId: 't1', truckName: 'Truck 1', day: '2026-12-26', total: '31.50', gallons: '10.4', photoPath: 'y', loggedBy: 'Ana' })
  assert.equal(strRow.total, 31.5); assert.equal(strRow.gallons, 10.4)
  // Blank/garbage leaves the numbers null (but the photo row is still created, so it shows in the queue).
  const empty = F.buildFuelLog({ id: 'f3', truckId: 't1', truckName: 'Truck 1', day: '2026-12-26', total: '', gallons: '', photoPath: 'z', loggedBy: 'Ana' })
  assert.equal(empty.total, null); assert.equal(empty.gallons, null)
})

test('approveFuelLog locks in final numbers and marks manual if the manager changed them', () => {
  const row = F.buildFuelLog({ id: 'f1', truckId: 't1', truckName: 'Truck 1', day: '2026-12-26', total: 26.81, gallons: 9.61, photoPath: 'x', loggedBy: 'Luis' })
  const approved = F.approveFuelLog(row, 26.81, 9.61, 'Boss')
  assert.equal(approved.approved, true); assert.equal(approved.source, 'crew'); assert.equal(approved.approved_by, 'Boss')
  const corrected = F.approveFuelLog(row, 30, 10, 'Boss')
  assert.equal(corrected.source, 'manual'); assert.equal(corrected.price_per_gal, 3)
})

test('needsAttention lists unapproved rows oldest first', () => {
  const rows = [
    { id: 'a', approved: true, logged_at: '2026-12-01T00:00:00Z' },
    { id: 'b', approved: false, logged_at: '2026-12-03T00:00:00Z' },
    { id: 'c', approved: false, logged_at: '2026-12-02T00:00:00Z' },
  ]
  assert.deepEqual(F.needsAttention(rows).map(r => r.id), ['c', 'b'])
})

test('hoursSinceFuel and missingFuel flag trucks over 28 hours, including trucks with no log at all', () => {
  const now = Date.parse('2026-12-26T12:00:00Z')
  const rows = [
    { truck_id: 't1', logged_at: new Date(now - 2 * 3600000).toISOString() },   // 2h ago: fine
    { truck_id: 't2', logged_at: new Date(now - 30 * 3600000).toISOString() },  // 30h ago: flagged
  ]
  assert.equal(Math.round(F.hoursSinceFuel(rows, 't1', now)), 2)
  assert.equal(F.hoursSinceFuel(rows, 't9', now), null)
  const trucks = [{ id: 't1', name: 'Truck 1' }, { id: 't2', name: 'Truck 2' }, { id: 't3', name: 'Truck 3' }]
  const missing = F.missingFuel(rows, trucks, now)
  assert.deepEqual(missing.map(m => m.truck.id).sort(), ['t2', 't3']) // t3 has no log ever -> flagged too
  assert.equal(missing.find(m => m.truck.id === 't3').hours, null)
})

test('approvedRows and sumFuel only count approved rows with real numbers', () => {
  const rows = [
    { approved: true, total: 26.81, gallons: 9.612 },
    { approved: true, total: 30, gallons: 10 },
    { approved: false, total: 999, gallons: 999 },   // not approved: must not count
    { approved: true, total: null, gallons: null },  // approved but no numbers (shouldn't happen, still skipped)
  ]
  const sum = F.sumFuel(rows)
  assert.equal(sum.gallons, 19.61)
  assert.equal(sum.total, 56.81)
  assert.equal(sum.expectedRebate, Math.round(19.61 * 0.15 * 100) / 100)
})

test('sumByTruck rolls up per truck', () => {
  const rows = [
    { truck_id: 't1', truck_name: 'Truck 1', approved: true, total: 10, gallons: 4 },
    { truck_id: 't1', truck_name: 'Truck 1', approved: true, total: 20, gallons: 8 },
    { truck_id: 't2', truck_name: 'Truck 2', approved: true, total: 15, gallons: 5 },
    { truck_id: 't2', truck_name: 'Truck 2', approved: false, total: 999, gallons: 999 },
  ]
  const byTruck = F.sumByTruck(rows).sort((a, b) => a.truckId.localeCompare(b.truckId))
  assert.equal(byTruck.length, 2)
  assert.equal(byTruck[0].fills, 2); assert.equal(byTruck[0].gallons, 12); assert.equal(byTruck[0].total, 30)
  assert.equal(byTruck[1].fills, 1); assert.equal(byTruck[1].gallons, 5)
})

test('forMonth filters by the day column prefix', () => {
  const rows = [{ day: '2026-12-01' }, { day: '2026-12-31' }, { day: '2027-01-01' }]
  assert.equal(F.forMonth(rows, '2026-12').length, 2)
  assert.equal(F.monthLabel('2026-12'), 'December 2026')
})
