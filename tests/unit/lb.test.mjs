import * as L from '../../src/hqLogic.js'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const ctx = {}; vm.createContext(ctx); vm.runInContext(readFileSync(new URL('../../extension/sync.js', import.meta.url),'utf8') + '\nthis.TMSync = TMSync', ctx)
const TMSync = ctx.TMSync

// Real entry shapes from the ops API (seen earlier in this session)
const marco = {"serviceResourceId":"0HnOF0000004gVJ0AY","firstName":"Marco","lastName":"RiveraTTM2","title":"Crew Leader","jobCount":5,"residentialJobCount":2,"residentialRevenue":5646,"revenue":9092,"revenuePerHour":null,"resAjs":2823,"resAjsPercentage":3.77,"truckPlus":{"count":1,"percentage":0.5},"oneSixthOrLess":{"count":0,"percentage":0},"googleReviews":{"count":1,"percentage":0.5},"nps":null,"npsResponseCount":null,"npsReturnRate":{"count":0,"percentage":0},"onsiteCancellations":{"count":0,"percentage":0},"rank":1,"metricRanks":{},"roleCode":"CSL"}
const kale = {"serviceResourceId":"0HnOF0000004AX30AM","firstName":"Kale","lastName":"Tanakattm","jobCount":62,"residentialJobCount":53,"residentialRevenue":38445.2,"revenue":42712.7,"resAjs":725.38,"truckPlus":{"count":10,"percentage":0.1887},"googleReviews":{"count":16,"percentage":0.30},"nps":0.99,"npsResponseCount":21,"onsiteCancellations":{"count":9,"percentage":0.127},"rank":2}

// Extension strips revenue
const s = TMSync.strip([marco])[0]
assert.equal(s.revenue, 9092); assert.equal(s.residentialRevenue, 5646) // revenue is synced now
assert.equal(TMSync.strip([{ firstName: 'A', secretField: 1 }])[0].secretField, undefined) // unknown fields still dropped
assert.equal(s.resAjs, 2823); assert.equal(s.firstName, 'Marco')
assert.equal(JSON.stringify(TMSync.strip(null)), '[]')
// Periods: last_month is last day of previous month
assert.equal(JSON.stringify(TMSync.periods(new Date(2026, 11, 15))), JSON.stringify([{period:'this_month',date:'2026-12-15'},{period:'last_month',date:'2026-11-30'}]))
assert.equal(JSON.stringify(TMSync.periods(new Date(2026, 0, 3))[1]), JSON.stringify({period:'last_month',date:'2025-12-31'}))
assert.equal(TMSync.due(null), true); assert.equal(TMSync.due(new Date().toISOString()), false)
assert.equal(TMSync.due(new Date(Date.now()-61*60000).toISOString()), true)

// Names
assert.equal(L.cleanLeaderName('Marco','RiveraTTM2'), 'Marco Rivera')
assert.equal(L.cleanLeaderName('Kale','Tanakattm'), 'Kale Tanaka')
const att = [{id:'t',name:'Kale Tanakka'},{id:'e1',name:'Owen Fisher'},{id:'e2',name:'Owen Mason'},{id:'m',name:'Marco Rivera'}]
const link = L.linkLeaderboard([kale, marco, {serviceResourceId:'x',firstName:'Owen',lastName:'Mason'},{serviceResourceId:'y',firstName:'Owen',lastName:'Zed'},{serviceResourceId:'z',firstName:'Nobody',lastName:'Here'}], att)
assert.equal(link.byEntry['0HnOF0000004AX30AM'],'t')   // misspelled last name, matched by first + 3 letters
assert.equal(link.byEntry['0HnOF0000004gVJ0AY'],'m')   // exact after stripping TTM2
assert.equal(link.byEntry['x'],'e2')                   // two Ethans, last name decides
assert.deepEqual(link.unlinked,['Owen Zed','Nobody Here'])  // ambiguous / unknown stay unlinked

// Row math: Kale 53 res jobs at 725 AJS is above 494, so any next job keeps him above
const r = L.leaderRow(kale)
assert.equal(r.aboveStandard, true); assert.ok(r.nextJobNeeded <= 0); assert.equal(r.comJobs, 9); assert.equal(r.reviews, 16)
const low = L.leaderRow({firstName:'A',lastName:'B',jobCount:2,residentialJobCount:2,resAjs:400})
assert.equal(low.aboveStandard,false); assert.equal(low.nextJobNeeded, 494*3-800) // 682
assert.equal(L.leaderRow({firstName:'A',lastName:'B'}).nextJobNeeded, null)
console.log('leaderboard + extension tests passed')
assert.equal(L.ajsGapText(L.leaderRow({firstName:'A',lastName:'B',jobCount:2,residentialJobCount:2,resAjs:400})), '1 job of $682 or 5 jobs of $532')
assert.equal(L.ajsGapText(L.leaderRow({firstName:'A',lastName:'B',jobCount:43,residentialJobCount:43,resAjs:418})), '1 job of $3,762 or 5 jobs of $1,148')
// the check: 43 jobs at $418 plus 4 at $1,311 averages $494
assert.ok((418*43 + 3762)/44 >= 494 && (418*43 + 5*1148)/48 >= 494 && (418*43 + 5*1147)/48 < 494)
// one job would need $1,760 -> two jobs of $1,127 (each extra job also has to cover its own $494)
assert.equal(L.ajsGapText({ resJobs: 6, resAjs: 494 - 1266/6, aboveStandard: false }), '1 job of $1,760 or 5 jobs of $748')
assert.equal(L.ajsGapText({ resJobs: 3, resAjs: 600 }), '') // already above
assert.equal(L.ajsGapText({ resJobs: 0, resAjs: null }), '')
assert.equal(L.ajsGapText(L.leaderRow(kale)), '')
console.log('gap text tests passed')
const att2 = [{id:'max',name:'Maxwell Vega Delgado'},{id:'x',name:'Maxi Smith'}]
assert.equal(L.linkLeaderboard([{serviceResourceId:'L',firstName:'Max',lastName:'Delgadottm'}], att2).byEntry.L, 'max')
// Two people who could both be "Max Delgado" stay unlinked
const att3 = [{id:'a',name:'Maxwell Delgado'},{id:'b',name:'Maximus Delgado'}]
assert.equal(L.linkLeaderboard([{serviceResourceId:'L',firstName:'Max',lastName:'Delgado'}], att3).byEntry.L, undefined)
console.log('nickname tests passed')
assert.equal(JSON.stringify(TMSync.backfillPeriods(new Date(2026, 11, 15), 3)), JSON.stringify([{period:'last_month',date:'2026-10-31'},{period:'last_month',date:'2026-09-30'},{period:'last_month',date:'2026-08-31'}]))
assert.equal(TMSync.backfillPeriods(new Date(2026, 1, 10), 6).map(p => p.date).join(','), '2025-12-31,2025-11-30,2025-10-31,2025-09-30,2025-08-31,2025-07-31')
console.log('backfill date tests passed')
const mr = L.leaderRow(marco)
assert.equal(mr.revenue, 9092); assert.equal(mr.resRevenue, 5646); assert.equal(mr.comRevenue, 3446); assert.equal(mr.comJobs, 3)
assert.equal(L.perJob(mr.comRevenue, mr.comJobs), 3446 / 3); assert.equal(L.perJob(null, 3), null); assert.equal(L.perJob(100, 0), null)
assert.equal(L.leaderRow(kale).comRevenue, 42712.7 - 38445.2 > 0 ? Math.max(0, 42712.7 - 38445.2) : 0)
assert.equal(L.leaderRow({ firstName: 'A', lastName: 'B', jobCount: 2, residentialJobCount: 2 }).revenue, null) // old snapshot: no revenue
console.log('revenue tests passed')
assert.equal(L.priceBucketIndex(728), 11) // $718 7/8, not $748
assert.equal(L.priceBucketIndex(748), 12); assert.equal(L.priceBucketIndex(823), 12); assert.equal(L.priceBucketIndex(824), 13); assert.equal(L.priceBucketIndex(1200), 13) // TP is above $823
assert.equal(L.priceBucketIndex(157.99), -1); assert.equal(L.priceBucketIndex(158), 0); assert.equal(L.priceBucketIndex(257), 0)
assert.equal(L.priceBucketIndex(318), 2); assert.equal(L.priceBucketIndex(468), 5); assert.equal(L.priceBucketIndex(null), null)
const dist = L.priceDistribution([100, 158, 318, 330, 728, 900, null])
assert.equal(dist.length, 15); assert.equal(dist[0].count, 1); assert.equal(dist[1].count, 1); assert.equal(dist[3].count, 2); assert.equal(dist[12].count, 1); assert.equal(dist[13].count, 0); assert.equal(dist[14].count, 1) // $900 is TP
const edge = L.priceDistribution([748, 823, 824, 2000]); assert.equal(edge.find(b => b.label === 'Full').count, 2); assert.equal(edge.find(b => b.label === 'TP').count, 2)
// colors by actual price
for (const [p, c] of [[15, 'red'], [318, 'red'], [318.99, 'red'], [319, 'purple'], [493, 'purple'], [493.5, 'purple'], [494, 'blue'], [823, 'blue'], [824, 'green'], [2000, 'green']]) assert.equal(L.priceBand(p), c, String(p))
const mix = L.priceDistribution([318, 340, 468, 494, 497, 748, 900])
assert.deepEqual(mix.find(b => b.label === '1/6').bands, { red: 1, purple: 1, blue: 0, green: 0 }) // 1/6 splits red/purple
assert.deepEqual(mix.find(b => b.label === '3/8').bands, { red: 0, purple: 1, blue: 2, green: 0 }) // 3/8 splits purple/blue
assert.equal(mix.find(b => b.label === 'Full').bands.blue, 1); assert.equal(mix.find(b => b.label === 'TP').bands.green, 1)
console.log('price point tests passed')
