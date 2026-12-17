import * as E from '../../src/eodLogic.js'
import assert from 'node:assert/strict'
const H = 3600000
const allPhotos = Object.fromEntries(E.PHOTO_SLOTS.map(s => [s.key, { path: 'x/' + s.key, takenAt: new Date().toISOString() }]))
const good = { truckId: 't17', load: 'partial', dump: 'transfer', gas: '1/2', gasNote: 'station closed', name: 'Brax', photos: allPhotos }

// Labels the operator reads
assert.equal(E.statusLabel({ load: 'mt' }), 'MT')
assert.equal(E.statusLabel({ load: 'full', dump: 'republic' }), 'Republic')
assert.equal(E.statusLabel({ load: 'partial', dump: 'transfer' }), 'Partial · Transfer')
assert.equal(E.gasLabel('full'), 'Full gas'); assert.equal(E.gasLabel('3/4'), '3/4 tank')

// Submit rules
assert.deepEqual(E.missingForSubmit(good), [])
assert.deepEqual(E.missingForSubmit({ ...good, dump: null }), ['where it dumps'])
assert.deepEqual(E.missingForSubmit({ ...good, load: 'mt', dump: null }), []) // MT needs no dump
assert.deepEqual(E.missingForSubmit({ ...good, gasNote: '  ' }), ["why it isn't gassed"])
assert.deepEqual(E.missingForSubmit({ ...good, gas: '3/4', gasNote: '' }), [])  // 3/4 needs no reason
const four = { ...allPhotos }; delete four.pile
assert.deepEqual(E.missingForSubmit({ ...good, photos: four }), ['1 photo'])
assert.deepEqual(E.missingForSubmit({ photos: {} }), ['truck', 'load', 'gas', '5 photos', 'your name'])

// Report row matches the database rules
const row = E.buildReport({ ...good, load: 'mt', dump: 'metal', gas: 'full', gasNote: 'ignored' }, 'Truck 17', 'r1')
assert.equal(row.dump, null); assert.equal(row.gas_note, null); assert.equal(row.photos.length, 5)
assert.equal(E.buildReport(good, 'Truck 17', 'r2').gas_note, 'station closed')

// Latest per truck + flags
const now = Date.parse('2026-12-16T14:00:00Z')
const reports = [
  { id: 'a', truck_id: 't17', submitted_at: '2026-12-15T23:00:00Z', load: 'mt', gas: 'full', photos: [] },
  { id: 'b', truck_id: 't17', submitted_at: '2026-12-16T00:30:00Z', load: 'partial', dump: 'republic', gas: '1/4', gas_note: 'late job', photos: [{ taken_at: '2026-12-15T05:00:00Z' }, { taken_at: '2026-12-16T00:20:00Z' }] },
  { id: 'c', truck_id: 't12', submitted_at: '2026-12-13T23:00:00Z', load: 'full', dump: 'metal', gas: 'full', photos: [] },
]
const latest = E.latestByTruck(reports)
assert.equal(latest.t17.id, 'b') // correction wins
const f = E.reportFlags(latest.t17, now).map(x => x.key)
assert.deepEqual(f, ['gas', 'partial', 'oldphoto'])
assert.deepEqual(E.reportFlags(latest.t12, now).map(x => x.key), ['stale'])
assert.deepEqual(E.reportFlags(undefined, now).map(x => x.key), ['none'])
assert.equal(E.isFresh(latest.t17, now), true); assert.equal(E.isFresh(latest.t12, now), false)

// Cleanup only touches folders older than 7 days
assert.deepEqual(E.expiredFolders(['2026-12-16', '2026-12-09', '2026-12-08', '2026-11-30', 'junk'], '2026-12-16'), ['2026-12-08', '2026-11-30'])
assert.equal(E.photoPath('2026-12-16', 17, 'bed', 'abc'), '2026-12-16/17-bed-abc.jpg')
const y = new Date(Date.now() - 86400000); y.setHours(10, 26)
assert.ok(E.timeLabel(y.toISOString()).startsWith('yesterday'))
console.log('eod logic tests passed')
// Dumps: Ortiz Metal (standard) and Nelson Metal (freon/fridges, key stays 'metal')
assert.deepEqual(E.DUMPS.map(d => d.label), ['Republic', 'Ortiz Metal', 'Nelson Metal', 'Transfer'])
assert.equal(E.statusLabel({ load: 'full', dump: 'ortiz' }), 'Ortiz Metal')
assert.equal(E.statusLabel({ load: 'full', dump: 'metal' }), 'Nelson Metal')
assert.equal(E.statusLabel({ load: 'partial', dump: 'ortiz' }), 'Partial · Ortiz Metal')
console.log('dump tests pass')
