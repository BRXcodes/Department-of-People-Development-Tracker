import test from 'node:test'
import assert from 'node:assert/strict'
import { weekRange, prevWeek, weekJobs, snapshotFor, snapshotTotals, opsDelta, buildDigest, digestText } from '../../src/hqDigest.js'
import { teamAjs, teamAjsLine, teamShares, personLever, coachDraft, AJS_COACH } from '../../src/ajsCoach.js'
import { suggestWins, allSuggestions, shoutText } from '../../src/hqRecognition.js'
import { belowAjsList, ajsNote, topFocus, buildPdFocus, perfByPerson, leaderIsStale } from '../../src/hqPd.js'
import { leaderRow } from '../../src/hqLogic.js'

const job = (p, extra = {}) => ({ t: 'Residential', s: 'Completed', p, st: p, m: {}, ...extra })

test('weekRange is the last full Mon-Sun', () => {
  assert.deepEqual(weekRange('2026-12-21'), { start: '2026-12-14', end: '2026-12-20' }) // Monday
  assert.deepEqual(weekRange('2026-12-24'), { start: '2026-12-14', end: '2026-12-20' }) // Thursday
  assert.deepEqual(weekRange('2026-12-20'), { start: '2026-12-07', end: '2026-12-13' }) // Sunday
  assert.deepEqual(prevWeek({ start: '2026-12-14', end: '2026-12-20' }), { start: '2026-12-07', end: '2026-12-13' })
})
test('weekJobs counts completed jobs once, residential AJS, crew discounts', () => {
  const r = weekRange('2026-12-21')
  const days = [
    { day: '2026-12-14', jobs: [job(400), job(600), job(900, { t: 'Commercial' }), job(500, { s: 'Cancelled' })] },
    { day: '2026-12-16', jobs: [job(500, { m: { ttmDiscount: 100 }, st: 400 })] },
    { day: '2026-12-25', jobs: [job(999)] },
  ]
  const w = weekJobs(days, r)
  assert.equal(w.jobs, 4); assert.equal(w.resJobs, 3); assert.equal(w.days, 2)
  assert.equal(Math.round(w.ajs), Math.round((400 + 600 + 400) / 3))
  assert.equal(w.discounts.count, 1); assert.equal(w.discounts.total, 100)
})
test('snapshotFor picks the same-month row and falls back to the final month row', () => {
  const rows = [
    { period: 'this_month', period_date: '2026-12-10', captured_at: 'a', entries: [] },
    { period: 'this_month', period_date: '2026-12-16', captured_at: 'b', entries: [] },
    { period: 'last_month', period_date: '2026-11-30', captured_at: 'c', entries: [] },
  ]
  assert.equal(snapshotFor(rows, '2026-12-20').captured_at, 'b')
  assert.equal(snapshotFor(rows, '2026-12-13').captured_at, 'a')
  assert.equal(snapshotFor(rows, '2026-11-30').captured_at, 'c')
  assert.equal(snapshotFor(rows, '2026-10-30'), null)
})
const entry = (id, first, o = {}) => ({ serviceResourceId: id, firstName: first, lastName: 'Test', jobCount: 20, residentialJobCount: 10, resAjs: 450, truckPlus: { count: 2, percentage: 0.1 }, oneSixthOrLess: { count: 4, percentage: 0.2 }, googleReviews: { count: 3, percentage: 0.15 }, nps: 0.8, npsResponseCount: 5, onsiteCancellations: { count: 1, percentage: 0.05 }, ...o })
test('snapshotTotals and opsDelta', () => {
  const a = snapshotTotals({ period_date: '2026-12-20', captured_at: 'x', entries: [entry('1', 'A'), entry('2', 'B', { resAjs: 550, googleReviews: { count: 5, percentage: 0.25 } })] })
  assert.equal(a.jobs, 40); assert.equal(a.reviews, 8); assert.equal(Math.round(a.resAjs), 500)
  assert.equal(Math.round(a.truckPlusShare * 100), 10); assert.equal(Math.round(a.nps), 80)
  const b = { ...a, asOf: '2026-12-13', reviews: 5, cancels: 0 }
  assert.deepEqual(opsDelta(a, b), { reviews: 3, cancels: 2 })
  assert.equal(opsDelta(a, { ...b, asOf: '2026-11-30' }), null)
  assert.equal(opsDelta(a, null), null)
})
test('buildDigest and text: missing sections are skipped, empty week says so, no NaN', () => {
  const none = buildDigest({ today: '2026-12-21', routeDays: [], snapshots: null })
  assert.equal(none.sections.jobs.empty, true)
  assert.match(digestText(none), /No synced jobs for this week/)
  const d = buildDigest({
    today: '2026-12-21',
    routeDays: [{ day: '2026-12-15', jobs: [job(500), job(300)] }, { day: '2026-12-09', jobs: [job(400)] }],
    snapshots: [{ period: 'this_month', period_date: '2026-12-20', captured_at: new Date().toISOString(), entries: [entry('1', 'A')] }],
    attMembers: [{ id: 'a1', name: 'Ann' }], attIncidents: [{ employee_id: 'a1', type: 'late', points: 1, date: '2026-12-15' }, { employee_id: 'a1', type: 'ncns', points: 10, date: '2026-10-01' }],
    safetyIncidents: [], safetyMembers: [],
    fleetTasks: [{ reported_at: '2026-12-16T10:00:00Z', down: true, truckName: 'Truck 17' }, { resolved_at: '2026-12-17T10:00:00Z' }],
    coachingLogs: [{ created_at: '2026-12-16T00:00:00Z' }, { follow_up_date: '2026-12-01' }], wins: [{ date: '2026-12-18' }],
  })
  const t = digestText(d)
  assert.doesNotMatch(t, /NaN|undefined/)
  assert.match(t, /Week of Dec 14-20/)
  assert.match(t, /Jobs 2 \| Res AJS \$400 \(goal \$494, last wk \$400\)/)
  assert.match(t, /Attendance: 1 incidents \(Late x1\)\. Safety: 0 clips\. At limit: 1/)
  assert.match(t, /Who: Ann/)
  assert.match(t, /Fleet: 1 opened, 1 fixed, 1 down \(Truck 17\)/)
  assert.match(t, /1 follow-ups overdue/)
  assert.match(t, /no comparison/)
  assert.equal(d.sections.ops.delta, null)
})

// ---- AJS coach ----
const row = o => leaderRow(entry('x', 'X', o))
test('teamAjs weights by res jobs; line reads in plain words', () => {
  const t = teamAjs([row({ resAjs: 400, residentialJobCount: 10 }), row({ resAjs: 600, residentialJobCount: 30 }), row({ resJobs: 0, residentialJobCount: 0, resAjs: null })])
  assert.equal(Math.round(t.ajs), 550); assert.equal(t.above, 1); assert.equal(t.counted, 2)
  assert.equal(teamAjsLine({ ...t, ajs: 453 }, { ajs: 494 }), 'Team res AJS $453, $41 under $494. Down $41 from last month')
  assert.equal(teamAjsLine({ ajs: null }, null), 'No res AJS yet this month')
})
test('personLever: floors and order', () => {
  const team = teamShares([row({ oneSixthOrLess: { count: 2, percentage: 0.2 } }), row({ oneSixthOrLess: { count: 2, percentage: 0.2 } }), row({ oneSixthOrLess: { count: 2, percentage: 0.2 } })])
  assert.ok(Math.abs(team.oneSixth - 0.2) < 1e-9)
  // fewer than 5 res jobs: never a lever
  assert.equal(personLever(row({ residentialJobCount: 4 }), team, []), null)
  // at or above standard: none
  assert.equal(personLever(row({ resAjs: 500 }), team, []), null)
  // discounts first
  const prices = Array.from({ length: 10 }, (_, i) => ({ list: 500, crewOff: i < 4 ? 50 : 0, promoOff: 0, paid: 500, known: true }))
  assert.equal(personLever(row(), team, prices).key, 'discounts')
  // no route data: discount lever skipped, not zeroed; 1/6 lever next
  assert.equal(personLever(row({ oneSixthOrLess: { count: 8, percentage: 0.4 } }), team, null).key, 'onesixth')
  // truck+ gap
  assert.equal(personLever(row({ truckPlus: { count: 0, percentage: 0 } }), { ...team, truckPlus: 0.1 }, null).key, 'truckplus')
  // minimum bands
  const cheap = Array.from({ length: 8 }, () => ({ list: 200, crewOff: 0, promoOff: 0, paid: 200, known: true }))
  assert.equal(personLever(row(), { oneSixth: 0.2, truckPlus: 0.1 }, cheap).key, 'minbands')
  assert.equal(personLever(row(), { oneSixth: 0.2, truckPlus: 0.1 }, null).key, 'none')
})
test('coachDraft: follow-up in 14 days, trigger ajs_lever', () => {
  const d = coachDraft('Ann', { key: 'none', text: 'No single lever stands out. Ride along (from this month\'s data, 9 jobs)' }, new Date(2026, 11, 16))
  assert.equal(d.followUp, '2026-12-30'); assert.equal(d.trigger, 'ajs_lever'); assert.equal(AJS_COACH.followUpDays, 14)
  assert.match(d.title, /^AJS: No single lever/)
})

// ---- recognition ----
test('suggestWins: floors, de-dup, streak window', () => {
  const now = new Date(2026, 11, 16)
  const e = { id: 'a', name: 'Ann Lee', streak: Infinity, myWins: [] }
  assert.deepEqual(suggestWins(e, { perf: row({ resAjs: 600, residentialJobCount: 7 }), now }), []) // under 8 jobs
  const w = suggestWins(e, { perf: row({ resAjs: 600, residentialJobCount: 9, googleReviews: { count: 6, percentage: 0.3 } }), now })
  assert.deepEqual(w.map(x => x.key), ['ajs_above', 'reviews_5'])
  assert.equal(w[0].title, 'Res AJS above $494 in December')
  const dup = suggestWins({ ...e, myWins: [{ title: 'Res AJS above $494 in December', date: '2026-12-02' }] }, { perf: row({ resAjs: 600, residentialJobCount: 9 }), now })
  assert.equal(dup.length, 0)
  // streak just reached 60 -> suggested; 70 days -> past the window
  assert.equal(suggestWins({ ...e, streak: 62 }, { now })[0].title, '60 days with no incidents')
  assert.equal(suggestWins({ ...e, streak: 70 }, { now }).length, 0)
  // personal best and up need history
  const person = { history: { '2026-09': { resJobs: 10, resAjs: 400 }, '2026-10': { resJobs: 10, resAjs: 420 }, '2026-11': { resJobs: 10, resAjs: 410 } } }
  const keys = suggestWins(e, { perf: row({ resAjs: 480, residentialJobCount: 12 }), person, months: ['2026-09', '2026-10', '2026-11'], now }).map(x => x.key)
  assert.deepEqual(keys, ['ajs_pb', 'ajs_up'])
  assert.equal(suggestWins(e, { perf: row({ resAjs: 480, residentialJobCount: 12 }), person: { history: {} }, months: [], now }).length, 0)
  // nps and no discounts
  const k2 = suggestWins(e, { perf: row({ resAjs: 400, nps: 0.95, npsResponseCount: 6, residentialJobCount: 12 }), discounts: { known: true, crew: { count: 0 } }, now }).map(x => x.key)
  assert.deepEqual(k2, ['nps_top', 'no_discounts'])
  assert.match(shoutText('Ann Lee', w[0]), /^Shout-out to Ann: Res AJS above \$494 in December/)
})
test('allSuggestions sorts by number of wins', () => {
  const now = new Date(2026, 11, 16)
  const a = { id: 'a', name: 'A A', streak: 30, myWins: [] }, b = { id: 'b', name: 'B B', streak: Infinity, myWins: [] }
  const res = allSuggestions([b, a], e => (e.id === 'a' ? { perf: row({ resAjs: 600, residentialJobCount: 9 }) } : {}), now)
  assert.deepEqual(res.map(x => x.emp.id), ['a'])
  assert.equal(res[0].wins.length, 2)
})

// ---- pd focus ----
const att = [{ id: 'a1', name: 'Ann Test' }, { id: 'a2', name: 'Bob Test' }]
test('belowAjsList gates on 5 res jobs', () => {
  const perf = { a1: row({ resAjs: 400, residentialJobCount: 3 }), a2: row({ resAjs: 400, residentialJobCount: 9 }), a3: row({ resAjs: 600, residentialJobCount: 9 }) }
  const l = belowAjsList(perf)
  assert.equal(l.counted, 2); assert.deepEqual(l.below.map(x => x.id), ['a2'])
  assert.equal(ajsNote(l), '1 of 2 are under $494 res AJS this month (people with 5+ res jobs)')
  assert.equal(ajsNote({ counted: 0, below: [] }), '')
})
test('perfByPerson links snapshot rows to attendance ids', () => {
  const p = perfByPerson({ entries: [entry('s1', 'Ann'), entry('s2', 'Nobody')] }, att)
  assert.deepEqual(Object.keys(p), ['a1'])
  assert.deepEqual(perfByPerson(null, att), {})
})
test('buildPdFocus ranks a 3-months-below person first with their name', () => {
  const mk = (period_date, ajs, period = 'last_month') => ({ period, period_date, captured_at: `${period_date}T10:00:00Z`, entries: [entry('s1', 'Ann', { resAjs: ajs }), entry('s2', 'Bob', { resAjs: 600 })] })
  const snapshots = [mk('2026-12-16', 440, 'this_month'), mk('2026-09-30', 450), mk('2026-10-31', 460), mk('2026-11-30', 430)]
  const { focus } = buildPdFocus({ snapshots, attMembers: att, schedule: [] }, new Date(2026, 11, 16))
  assert.equal(focus[0].name, 'Ann Test')
  const top = topFocus(focus, 3)
  assert.equal(top[0].red, true); assert.match(top[0].text, /Below \$494 res AJS/)
})
test('leaderIsStale after 36 hours', () => {
  assert.equal(leaderIsStale({ captured_at: new Date(Date.now() - 3600000).toISOString() }), false)
  assert.equal(leaderIsStale({ captured_at: new Date(Date.now() - 40 * 3600000).toISOString() }), true)
  assert.equal(leaderIsStale(null), true)
})
