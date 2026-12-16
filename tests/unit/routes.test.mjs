import * as L from '../../src/hqLogic.js'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const ctx = {}; vm.createContext(ctx); vm.runInContext(readFileSync(new URL('../../extension/sync.js', import.meta.url),'utf8') + '\nthis.TMSync = TMSync', ctx)
const T = ctx.TMSync, J = x => JSON.parse(JSON.stringify(x))
// dates
const first = J(T.routeDates(new Date(2026, 11, 16), true))
assert.equal(first[0], '2026-12-16'); assert.equal(first.at(-1), '2026-11-01'); assert.equal(first.length, 46)
const later = J(T.routeDates(new Date(2026, 0, 3), false))
assert.equal(later[0], '2026-01-03'); assert.equal(later.at(-1), '2025-12-27'); assert.equal(later.length, 8)
// strip: PII gone, prices kept, crew kept
const raw = [{ id: 'r1', name: 'Truck 4', crewMembers: [{ id: 'c1', firstName: 'Kale', lastName: 'Tanakattm', title: 'CL', phone: '555' }, { id: 'c2', firstName: 'Max', lastName: 'Delgado' }],
  appointments: [
    { productTotal: 728, subtotal: 700, type: 'residential', rawType: 'Residential', status: 'completed', jobId: 'j1', contactName: 'Jane Doe', contactPhone: '801', address: '1 Main St', notes: 'gate code 1234' },
    { productTotal: null, type: 'residential', status: 'completed' },
    { productTotal: '258', type: 'commercial', status: 'completed' },
  ] }]
const out = J(T.stripRoutes(raw))
assert.equal(out.length, 2)
assert.deepEqual(out[0], { p: 728, st: 700, m: {}, t: 'residential', rt: 'Residential', s: 'completed', c: [{ id: 'c1', n: 'Kale Tanakattm' }, { id: 'c2', n: 'Max Delgado' }] })
assert.equal(out[1].p, 258)
const blob = JSON.stringify(out); for (const pii of ['Jane', '801', 'Main', 'gate', '555', 'j1', 'Truck']) assert.ok(!blob.includes(pii), pii)
assert.equal(J(T.stripRoutes({ routes: raw })).length, 2); assert.equal(J(T.stripRoutes(null)).length, 0)
// index + matching
const days = [
  { day: '2026-12-02', jobs: [...out, { p: 498, t: 'residential', s: 'scheduled', c: [{ id: 'c1', n: 'Kale Tanaka' }] }, { p: 100, t: 'national', s: 'completed', c: [{ id: 'c1', n: 'Kale Tanaka' }] }] },
  { day: '2026-12-03', jobs: [{ p: 150, t: 'residential', s: 'Completed', c: [{ id: 'zz', n: 'Kale Tanaka' }] }, { p: 800, t: 'residential', s: 'completed', c: [{ id: 'k', n: 'Kyle Smithers' }] }] },
  { day: '2026-11-30', jobs: [{ p: 300, t: 'residential', s: 'completed', c: [{ id: 'c1', n: 'Kale Tanaka' }] }] },
]
const inDec = L.daysInPeriod(days, '2026-12-02'); assert.equal(inDec.length, 1)
const idx = L.routePriceIndex(L.daysInPeriod(days, '2026-12-16'))
assert.deepEqual(L.pricesForRow(idx, { key: 'other', name: 'Kale Tanaka' }).map(j => j.list), [728, 150]) // name match, ttm stripped, commercial/scheduled/national excluded
assert.deepEqual(L.pricesForRow(idx, { key: 'c2', name: 'Whoever' }).map(j => j.list), [728]) // id match, both crew credited
assert.deepEqual(L.pricesForRow(idx, { key: 'x', name: 'Kyle Smith' }).map(j => j.list), [800]) // first + 3 letters
assert.deepEqual(L.pricesForRow(idx, { key: 'x', name: 'Nobody Here' }), [])
const d = L.priceDistribution([728, 150, 800])
assert.equal(d.find(b => b.label === '7/8').count, 1); assert.equal(d[0].count, 1); assert.equal(d.find(b => b.label === 'Full').count, 1); assert.equal(d.find(b => b.label === 'TP').count, 0) // $800 is Full, TP starts at $823
assert.ok(idx.types.has('national'))
// money fields: kept as numbers only, PII still dropped
const money = J(T.stripRoutes([{ crewMembers: [{ id: 'b', firstName: 'Bennett', lastName: 'Cole2' }], appointments: [
  { productTotal: 69, subtotal: 15, discountAmount: 54, totalPrice: '15.00', priceListId: 'a0X9', taxExempt: true, discounts: [{ amount: 54, reason: 'budget', approvedBy: 'Jane' }], contactName: 'Pat Smith', address: '9 Elm', type: 'residential', status: 'completed' },
  { productTotal: 158, subtotal: 50, type: 'residential', status: 'completed' }] }]))
assert.deepEqual(money[0].m, { discountAmount: 54, totalPrice: 15, discounts_sum: 54, discounts_count: 1 })
assert.equal(money[0].st, 15)
for (const pii of ['Pat', 'Elm', 'budget', 'Jane', 'a0X9']) assert.ok(!JSON.stringify(money).includes(pii), pii)
// charged price: crew (ttm) vs promo discounts
assert.deepEqual(L.jobPrice({ p: 158, st: 120, m: { ttmDiscount: 14.3, promoDiscount: 23.7, totalWithTax: 129 } }),
  { list: 158, paid: 120, crewOff: 14.3, promoOff: 23.7, crewPrice: 143.7, known: true }) // the job the audit found: both discounts
assert.deepEqual(L.jobPrice({ p: 69, st: 15, m: { ttmDiscount: 54 } }), { list: 69, paid: 15, crewOff: 54, promoOff: 0, crewPrice: 15, known: true }) // Bennett's TV
assert.deepEqual(L.jobPrice({ p: 498, st: 448.2, m: { promoDiscount: 49.8 } }), { list: 498, paid: 448.2, crewOff: 0, promoOff: 49.8, crewPrice: 498, known: true }) // Costco: crew keeps full price
assert.deepEqual(L.jobPrice({ p: 300, st: 280, m: {} }), { list: 300, paid: 280, crewOff: 0, promoOff: 20, crewPrice: 300, known: true }) // unlabeled: not the crew's
assert.deepEqual(L.jobPrice({ p: 300, st: 320, m: {} }), { list: 300, paid: 300, crewOff: 0, promoOff: 0, crewPrice: 300, known: true })
assert.equal(L.jobPrice({ p: 300 }).known, false) // synced before 1.4
const bIdx = L.routePriceIndex([{ day: '2026-12-12', jobs: [
  { p: 69, st: 15, m: { ttmDiscount: 54 }, t: 'residential', s: 'completed', c: [{ id: 'b', n: 'Bennett Cole2' }] },
  { p: 158, st: 50, m: { ttmDiscount: 108 }, t: 'residential', s: 'completed', c: [{ id: 'b', n: 'Bennett Cole2' }] },
  { p: 498, st: 448.2, m: { promoDiscount: 49.8 }, t: 'residential', s: 'completed', c: [{ id: 'b', n: 'Bennett Cole2' }] }] }])
const bj = L.pricesForRow(bIdx, { key: 'x', name: 'Bennett Cole2' })
assert.equal(L.priceDistribution(bj.map(j => j.crewPrice))[0].count, 2) // $15 and $50 under $158
const ds = L.discountSummary(bj)
assert.equal(ds.crew.count, 2); assert.equal(ds.crew.total, 162); assert.equal(ds.promo.count, 1); assert.equal(ds.promo.total, 49.8)
assert.equal(L.discountSummary([{ list: 300, paid: 300, crewOff: 0, promoOff: 0, known: false }]).known, false)
console.log('routes tests pass')
