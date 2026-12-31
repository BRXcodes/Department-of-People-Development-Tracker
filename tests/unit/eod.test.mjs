import * as E from '../../src/eodLogic.js'
import assert from 'node:assert/strict'
const H = 3600000
const allPhotos = Object.fromEntries(E.PHOTO_SLOTS.map(s => [s.key, { path: 'x/' + s.key, takenAt: new Date().toISOString() }]))
const good = { truckId: 't17', load: 'partial', dump: 'transfer', gas: '1/2', gasNote: 'station closed', gassedUp: false, name: 'Brax', photos: allPhotos }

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
// Fuel: "gassed up?" must be answered; "yes" needs a pump photo uploaded.
assert.deepEqual(E.missingForSubmit({ ...good, gassedUp: null }), ['gassed up?'])
assert.deepEqual(E.missingForSubmit({ ...good, gassedUp: true }), ['pump photo'])
assert.deepEqual(E.missingForSubmit({ ...good, gassedUp: true, fuelPhotoDone: true }), [])
assert.deepEqual(E.missingForSubmit({ photos: {} }), ['truck', 'load', 'gas', '5 photos', 'gassed up?', 'your name'])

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
// ---- status that lasts + manager updates
{
  const rep = (load, dump, iso, by = 'Crew Kit') => ({ id: 'r' + iso, truck_id: 't1', load, dump, submitted_by: by, submitted_at: iso })
  const upd = (load, dump, iso, note) => ({ id: 'u' + iso, truck_id: 't1', load, dump, note, updated_by: 'Manager Mo', updated_at: iso })
  assert.equal(E.currentStatus(null, null), null)
  // an EOD alone is the status, however old
  const old = E.currentStatus(rep('partial', 'ortiz', '2026-12-10T23:00:00Z'), null)
  assert.deepEqual([old.load, old.dump, old.source, old.by, old.note], ['partial', 'ortiz', 'eod', 'Crew Kit', null])
  // a later manager update wins and carries its comment
  const newer = E.currentStatus(rep('partial', 'ortiz', '2026-12-10T23:00:00Z'), upd('full', 'ortiz', '2026-12-11T20:00:00Z', 'SLC2 added their leftovers'))
  assert.deepEqual([newer.load, newer.source, newer.by, newer.note], ['full', 'update', 'Manager Mo', 'SLC2 added their leftovers'])
  assert.ok(newer.report && newer.report.load === 'partial') // the EOD (photos, gas) is still attached
  // a newer EOD replaces an older update
  const back = E.currentStatus(rep('mt', null, '2026-12-12T23:00:00Z'), upd('full', 'ortiz', '2026-12-11T20:00:00Z'))
  assert.deepEqual([back.load, back.source, back.dump], ['mt', 'eod', null])
  assert.equal(E.currentStatus(null, upd('mt', null, '2026-12-11T20:00:00Z')).source, 'update')
  // newest update per truck
  assert.equal(E.latestUpdateByTruck([upd('full', 'metal', '2026-12-11T10:00:00Z'), upd('mt', null, '2026-12-11T18:00:00Z')]).t1.load, 'mt')
  // age in local calendar days
  const now = new Date(2026, 11, 14, 9, 0).getTime()
  assert.equal(E.daysAgo(new Date(2026, 11, 14, 1, 0).toISOString(), now), 0)
  assert.equal(E.ageLabel(new Date(2026, 11, 13, 23, 59).toISOString(), now), 'yesterday')
  assert.equal(E.ageLabel(new Date(2026, 11, 11, 12, 0).toISOString(), now), '3 days ago')
  // filters follow the current status, not freshness (a stale partial still shows under Partial)
  const partialOrtiz = { load: 'partial', dump: 'ortiz' }, fullNelson = { load: 'full', dump: 'metal' }
  assert.equal(E.matchesFilter('partial', partialOrtiz, false, null), true)
  assert.equal(E.matchesFilter('metal', fullNelson, false, null), true)
  assert.equal(E.matchesFilter('ortiz', partialOrtiz, true, null), false) // partials are not "full at Ortiz"
  assert.equal(E.matchesFilter('none', partialOrtiz, false, null), false) // an older EOD still counts as having one
  assert.equal(E.matchesFilter('none', partialOrtiz, true, null), false)
  assert.equal(E.matchesFilter('none', null, false, null), true)          // nothing on record
  assert.equal(E.matchesFilter('mt', null, false, null), false)
  assert.equal(E.matchesFilter('partial', partialOrtiz, true, [{}]), true) // a can't-drive truck still shows under its status
  assert.equal(E.matchesFilter('mt', partialOrtiz, true, [{}]), false)
  // update form rules
  assert.deepEqual(E.missingForUpdate({ load: 'partial', dump: null, name: ' ' }), ['where it dumps', 'your name'])
  assert.deepEqual(E.missingForUpdate({ load: 'mt', name: 'Mo' }), [])
  const row = E.buildUpdate({ load: 'mt', dump: 'ortiz', name: ' Mo ', note: '  emptied  ' }, { id: 't1', name: 'Truck 1' }, 'u1')
  assert.deepEqual([row.dump, row.updated_by, row.note, row.truck_name], [null, 'Mo', 'emptied', 'Truck 1'])
  assert.equal(E.buildUpdate({ load: 'full', dump: 'metal', name: 'Mo', note: '' }, { id: 't1', name: 'Truck 1' }, 'u2').note, null)
  console.log('status persistence tests pass')
}
