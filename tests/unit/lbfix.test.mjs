import test from 'node:test'
import assert from 'node:assert/strict'
import * as L from '../../src/hqLogic.js'
import * as B from '../../src/lbLogic.js'
import * as T from '../../src/leaderboardTrends.js'
import * as D from '../../src/lbDay.js'
const job = (s, p, c, extra = {}) => ({ p, st: p, m: {}, t: 'residential', s, c, ...extra })
test('B1 isCompletedJob uses real ops status strings', () => {
  for (const s of ['Completed', 'completed', 'COMPLETED']) assert.equal(L.isCompletedJob({ s }), true, s)
  for (const s of ['Incomplete', 'incomplete', 'Not complete', 'cannot_complete', 'Cannot Complete', 'scheduled', 'cancelled', null, undefined, '']) assert.equal(L.isCompletedJob({ s }), false, String(s))
  assert.equal(L.isCompletedJob(null), false)
})
test('B2 merged person keeps jobs credited to every ops id', () => {
  const A = { id: 'A', n: 'Stormy Silva1' }, Bc = { id: 'B', n: 'Stormy Silva2' }
  const days = [{ day: '2026-12-02', jobs: [job('completed', 500, [A]), job('completed', 600, [A]), job('completed', 700, [Bc])] }]
  const idx = L.routePriceIndex(days)
  const mk = (id, last, jobs) => ({ serviceResourceId: id, firstName: 'Stormy', lastName: last, jobCount: jobs, residentialJobCount: jobs, resAjs: 600, rank: 1 })
  const rows = L.mergeLeaderEntries([mk('A', 'Silva1', 2), mk('B', 'Silva2', 1), mk('C', 'Other', 4)]).map(L.leaderRow)
  const me = rows.find(r => r.name === 'Stormy Silva')
  assert.deepEqual([...me.ids].sort(), ['A', 'B'])
  assert.equal(L.pricesForRow(idx, me).length, 3)
  // id-only match (name differs) still finds both ids, no duplicates
  assert.equal(L.pricesForRow(idx, { key: 'A', ids: ['A', 'B'], name: 'Someone Else' }).length, 3)
  // a job with both ids on the crew is counted once
  const both = L.routePriceIndex([{ day: 'd', jobs: [job('completed', 500, [A, Bc])] }])
  assert.equal(L.pricesForRow(both, { key: 'A', ids: ['A', 'B'], name: 'Stormy Silva' }).length, 1)
  // unmerged single row: ids is its own id
  assert.deepEqual(L.leaderRow(mk('Z', 'Zed', 1)).ids, ['Z'])
})
test('B3 empty this_month carries over last month only when asked', () => {
  const empty = { period: 'this_month', period_date: '2026-12-01', entries: [] }
  const zero = { entries: [{ jobCount: 0 }, { jobCount: 0 }] }
  const last = { period: 'last_month', period_date: '2026-11-30', entries: [{ jobCount: 9 }] }
  assert.equal(B.snapshotIsEmpty(empty), true); assert.equal(B.snapshotIsEmpty(zero), true); assert.equal(B.snapshotIsEmpty(last), false); assert.equal(B.snapshotIsEmpty(null), true)
  assert.deepEqual(B.pickThisMonth(empty, last, true), { snapshot: last, carriedOver: 'last_month' })
  assert.deepEqual(B.pickThisMonth(empty, last, false), { snapshot: empty, carriedOver: null }) // HQ / Profile unchanged
  assert.equal(B.pickThisMonth(last, last, true).carriedOver, null)
  assert.equal(B.pickThisMonth(empty, { entries: [] }, true).snapshot, empty)
  assert.equal(B.monthLabel('2026-11-30'), 'November 2026')
  assert.equal(B.monthLabel(null), '')
  assert.equal(B.lastMonthEnd(new Date(2026, 11, 1)), '2026-11-30')
})
test('B4 last month fallback is flagged', () => {
  const x = { period_date: '2026-11-30' }, old = { period_date: '2026-10-31' }
  assert.deepEqual(B.pickLastMonth(x, old, '2026-11-30'), { snapshot: x, fallback: false, expectedDate: '2026-11-30' })
  assert.equal(B.pickLastMonth(null, old, '2026-11-30').fallback, true)
  assert.equal(B.pickLastMonth(null, null, '2026-11-30').fallback, false)
})
test('syncStatus boundaries', () => {
  const now = Date.parse('2026-12-16T18:00:00Z'), ago = h => new Date(now - h * 3600000).toISOString()
  assert.equal(B.syncStatus(ago(25.9), now).level, 'ok')
  assert.equal(B.syncStatus(ago(26), now).level, 'old')
  assert.equal(B.syncStatus(ago(72), now).level, 'old')
  assert.equal(B.syncStatus(ago(72.1), now).level, 'stale')
  assert.equal(B.syncStatus(null, now).level, 'stale'); assert.equal(B.syncStatus('junk', now).level, 'stale')
  assert.match(B.syncStatus(ago(3), now).text, /^Stats from .*\(3h ago\)$/)
})
test('coachLine and matchMe', () => {
  const row = (resJobs, resAjs) => L.leaderRow({ serviceResourceId: 'k', firstName: 'A', lastName: 'B', jobCount: resJobs, residentialJobCount: resJobs, resAjs })
  assert.equal(B.coachLine(row(0, null)), 'No residential jobs yet this month.')
  assert.equal(B.coachLine(row(5, 544)), "You're $50 above $494. Keep it up.")
  assert.equal(B.coachLine(row(4, 450)), 'One job at $670 gets you to $494.') // 494 + 44*4
  assert.match(B.coachLine(row(10, 200)), /^You're \$294 under \$494/) // one-job target > 3x standard: show the gap
  assert.match(B.coachLine(row(5, 544), { deltaRank: 3, deltaAjs: 12, sinceLabel: 'Dec 9' }), /Up 3 spots, res AJS up \$12 since Dec 9\.$/)
  const rows = [{ key: 'A', ids: ['A', 'B'], name: 'Stormy Silva' }, { key: 'C', ids: ['C'], name: 'Kale Tanaka' }]
  assert.equal(B.matchMe(rows, 'B', '').key, 'A') // stored id is the other half of a merged person
  assert.equal(B.matchMe(rows, 'zzz', 'kale  tanaka').key, 'C') // by name
  assert.equal(B.matchMe(rows, '', ''), null)
  assert.equal(B.teamAjs([{ resJobs: 2, resAjs: 400, aboveStandard: false }, { resJobs: 2, resAjs: 600, aboveStandard: true }, { resJobs: 0, resAjs: null }]).ajs, 500)
})
const entry = (id, last, jobs, ajs, rank) => ({ serviceResourceId: id, firstName: 'P', lastName: last, jobCount: jobs, residentialJobCount: jobs, resAjs: ajs, rank, metricRanks: { resAjs: rank } })
test('trends: baseline, deltas, merged rows, single point', () => {
  const snap = (d, ents) => ({ period_date: d, entries: ents })
  const hist = [
    snap('2026-12-02', [entry('a', 'Aa', 2, 400, 2), entry('b', 'Bb', 2, 500, 1)]),
    snap('2026-12-09', [entry('a', 'Aa', 5, 450, 2), entry('b', 'Bb', 5, 480, 1)]),
    snap('2026-12-16', [entry('a', 'Aa', 9, 520, 1), entry('b', 'Bb', 9, 470, 2), entry('n', 'New', 1, 900, 3)]),
  ]
  const prep = T.prepareHistory([...hist].reverse()) // order must not matter
  assert.deepEqual(prep.map(p => p.date), ['2026-12-02', '2026-12-09', '2026-12-16'])
  const a = prep[2].rows.find(r => r.key === 'a')
  const t = T.trendFor(prep, a)
  assert.equal(t.since, '2026-12-09'); assert.equal(t.deltaAjs, 70); assert.equal(t.deltaRank, 1); assert.equal(t.points.length, 3)
  assert.equal(t.sinceLabel, 'Dec 9')
  assert.equal(T.trendFor(prep, prep[2].rows.find(r => r.key === 'n')), null) // new this week: no arrow
  assert.equal(T.trendFor(prep.slice(0, 1), a), null) // single point
  assert.equal(T.trendFor([], a), null)
  // fewer than 7 days of history: earliest of the month
  assert.equal(T.trendFor(prep.slice(1), a).since, '2026-12-09')
  // merged person ("Silva1"+"Silva2") is followed by key or name across days
  const m = T.prepareHistory([
    snap('2026-12-02', [entry('s1', 'Silva1', 2, 400, 1), entry('s2', 'Silva2', 2, 600, 1), entry('o', 'Oo', 2, 300, 2)]),
    snap('2026-12-16', [entry('s1', 'Silva1', 4, 450, 1), entry('s2', 'Silva2', 4, 650, 1), entry('o', 'Oo', 4, 300, 2)]),
  ])
  const sil = m[1].rows.find(r => r.name === 'P Silva')
  assert.deepEqual(sil.ids.sort(), ['s1', 's2'])
  assert.equal(T.trendFor(m, sil).deltaAjs, 50)
  const sp = T.sparkline(t.points, 494); assert.ok(sp.line.split(' ').length === 3); assert.equal(T.sparkline([t.points[0]], 494), null)
  assert.equal(B.trendText(t), 'Up 1 spot, res AJS up $70 since Dec 9.')
})
test('dayResults: completed residential only, credit per crew member', () => {
  const A = { id: 'A', n: 'Kale Tanakattm' }, Bc = { id: 'B', n: 'Max Delgado' }
  const jobs = [
    job('completed', 600, [A, Bc]),
    job('Incomplete', 900, [A]),
    job('completed', 400, [A], { m: { ttmDiscount: 100 }, st: 300 }),
    job('completed', 300, [Bc], { t: 'commercial' }),
  ]
  const r = D.dayResults(jobs)
  assert.equal(r.jobs, 3); assert.equal(r.resJobs, 2)
  assert.equal(r.ajs, (600 + 300) / 2) // crew price = list - crew discount
  assert.equal(r.crewOffCount, 1); assert.equal(r.crewOffTotal, 100)
  const kale = r.people.find(p => p.name === 'Kale Tanaka'); assert.equal(kale.resJobs, 2)
  assert.equal(r.people.find(p => p.name === 'Max Delgado').resJobs, 1)
  assert.equal(D.dayResults(null).ajs, null)
})
test('week helpers', () => {
  assert.deepEqual(D.weekRange('2026-12-21'), { start: '2026-12-14', end: '2026-12-20' }) // Monday
  assert.deepEqual(D.weekRange('2026-12-16'), { start: '2026-12-07', end: '2026-12-13' }) // Wednesday
  assert.deepEqual(D.weekRange('2026-12-20'), { start: '2026-12-07', end: '2026-12-13' }) // Sunday
  assert.deepEqual(D.weekRange('2027-01-04'), { start: '2026-12-28', end: '2027-01-03' })
  assert.equal(D.yesterdayOf(new Date(2026, 0, 1)), '2025-12-31')
  const days = [{ day: '2026-12-14', jobs: [job('completed', 500, [])] }, { day: '2026-12-15', jobs: [job('completed', 700, [])] }, { day: '2026-12-22', jobs: [job('completed', 100, [])] }, { day: '2026-12-16', jobs: [] }]
  const w = D.weekJobs(days, '2026-12-14', '2026-12-20')
  assert.equal(w.jobs, 2); assert.equal(w.days, 2); assert.equal(w.ajs, 600); assert.equal(w.byDay.length, 3)
  assert.equal(D.weekJobs([], '2026-12-14', '2026-12-20').ajs, null)
  assert.equal(D.snapshotOnOrBefore([{ period_date: '2026-12-10' }, { period_date: '2026-12-13' }, { period_date: '2026-12-15' }], '2026-12-14').period_date, '2026-12-13')
  assert.equal(D.snapshotOnOrBefore([], '2026-12-14'), null)
})
