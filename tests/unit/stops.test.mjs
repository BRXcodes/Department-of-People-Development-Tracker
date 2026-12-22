import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import assert from 'node:assert/strict'
const c = {}; vm.createContext(c)
vm.runInContext(readFileSync(new URL('../../extension/stops.js', import.meta.url), 'utf8') + '\nthis.X = TMStops', c)
const S = c.X, J = x => JSON.parse(JSON.stringify(x))
const raw = [{ name: 'Truck 4', crewMembers: [{ firstName: 'Ann' }, { firstName: 'Bo' }], appointments: [
  { city: 'Sandy', postalCode: '84070', latitude: 40.5712, longitude: -111.8851, address: '55 Elm Ave', contactName: 'Pat Customer', contactPhone: '801-555-0100',
    contactEmail: 'pat@example.com', notes: 'gate 4321', businessName: 'Acme', scheduledStartTime: '2026-12-01T12:00:00-07:00', scheduledEndTime: '2026-12-01T14:00:00-07:00',
    actualStartTime: '2026-12-01T19:20:00Z', actualEndTime: '2026-12-01T20:05:00Z', productTotal: 428, type: 'residential', status: 'completed' },
  { city: 'Draper', postalCode: '84020', latitude: 40.52, longitude: -111.86, scheduledStartTime: '2026-12-01T08:00:00-07:00', scheduledEndTime: '2026-12-01T10:00:00-07:00',
    actualStartTime: '2026-12-01T15:05:00Z', actualEndTime: '2026-12-01T16:00:00Z', productTotal: 258, type: 'commercial', status: 'cannot_complete' },
  { city: 'Smallville', latitude: 12, longitude: 5, productTotal: 'x', type: 'weird', status: 'Completed' },
] }, { appointments: [] }]
test('stops: strips, orders, rounds', () => {
  const rows = J(S.stripStops(raw, '2026-12-01'))
  assert.equal(rows.length, 3)
  assert.equal(rows[0].city, 'Draper'); assert.equal(rows[0].seq, 1); assert.equal(rows[0].arrived, 485); assert.equal(rows[0].done, false)
  assert.equal(rows[1].city, 'Sandy'); assert.equal(rows[1].win_start, 720); assert.equal(rows[1].arrived, 740)
  assert.equal(rows[1].lat, 40.57); assert.equal(rows[1].lon, -111.89); assert.equal(rows[1].kind, 'residential'); assert.equal(rows[1].crew, 2)
  assert.equal(rows[2].city, null); assert.equal(rows[2].lat, null); assert.equal(rows[2].price, null); assert.equal(rows[2].kind, null)
  const blob = JSON.stringify(rows)
  for (const pii of ['Elm', 'Pat', '801', 'pat@', 'gate', 'Acme', 'Truck', 'Ann', 'Smallville', '40.5712']) assert.ok(!blob.includes(pii), pii)
  assert.deepEqual(J(S.stripStops(null, 'x')), [])
})
