import test from 'node:test'
import assert from 'node:assert/strict'
import * as P from '../../src/pdLogic.js'
import { cardStats, removalSummary, blankExisting } from '../../src/pdCardLogic.js'
import { parseWeekStart } from '../../src/store.js'
const { slcLookup, PD_REMINDER } = P

test('pickSlcWeek: only the row for exactly that Monday', () => {
  const weeks = [{ week_start: '2026-12-14', data: [1] }, { week_start: '2026-12-07', data: [2] }]
  assert.equal(P.pickSlcWeek(weeks, '2026-12-14').data[0], 1)
  assert.equal(P.pickSlcWeek(weeks, '2026-12-21'), null) // next week not uploaded: never fall back to this week
  assert.equal(P.pickSlcWeek(weeks, '2026-12-07').data[0], 2)
  assert.equal(P.pickSlcWeek([{ week_start: '2026-12-21T00:00:00+00:00' }], '2026-12-21').week_start.slice(0, 10), '2026-12-21')
  assert.equal(P.pickSlcWeek(undefined, '2026-12-21'), null)
})
test('no SLC week: everyone is "unknown" (null), planWeek treats that as available', () => {
  const works = slcLookup(null, [{ id: 'a', name: 'A B' }])
  assert.equal(works('a', 0), null)
})

const row = (date, scenario = '2', extra = {}) => ({ id: 'r' + date, member_id: 'T', scenario, date, assignee_id: 'bm1', ...extra })
test('countedScenario: skipped scenarios do not reset the cooldown', () => {
  assert.equal(P.countedScenario(row('2026-12-10'), { outcome: 'no_show' }, 'done'), null)         // manager says it did not happen
  assert.equal(P.countedScenario(row('2026-12-10'), undefined, 'missed'), null)                    // marked missed on the board
  assert.equal(P.countedScenario(row('2026-12-10'), undefined, 'open'), null)                      // never touched
  assert.equal(P.countedScenario(row('2026-12-10'), undefined, 'done').outcome, 'done')
  assert.equal(P.countedScenario(row('2026-12-10'), undefined, 'none').outcome, null)              // task cleared by New Week: benefit of the doubt
  assert.equal(P.countedScenario(row('2026-12-10'), { outcome: 'closed' }, 'open').outcome, 'closed') // answer beats the checkbox
  assert.equal(P.countedScenario(row('2026-12-10'), { outcome: 'stuck' }, 'missed').outcome, 'stuck')
})
test('lastScenarioFor: newest counted one, ignores meetings, future dates and other people', () => {
  const rows = [row('2026-12-14', '3.1'), row('2026-12-08', '2'), { ...row('2026-12-15', 'Morning Meeting'), member_id: 'T' }, { ...row('2026-12-12'), member_id: 'X' }, row('2026-12-30', '1')]
  const statusOf = r => (r.date === '2026-12-14' ? 'missed' : 'done')
  const last = P.lastScenarioFor('T', rows, () => undefined, statusOf, '2026-12-16')
  assert.deepEqual(last, { date: '2026-12-08', scenario: '2', outcome: 'done' }) // the Dec 14 one was missed, so Dec 8 stands
  assert.equal(P.lastScenarioFor('T', rows, () => undefined, () => 'open', '2026-12-16'), null)
})
test('taskStatusFor', () => {
  const tasks = [{ memberId: 'bm1', name: 'Scenario 2 — Tom Smith', days: ['2026-12-10'], completions: { '2026-12-10': 'done' } },
    { memberId: 'bm1', name: 'Scenario 2 — Tim Jones', days: ['2026-12-10'], completions: {} }]
  assert.equal(P.taskStatusFor(row('2026-12-10'), tasks, 'Tom Smith', 'Scenario 2'), 'done')
  assert.equal(P.taskStatusFor(row('2026-12-10'), tasks, 'Tim Jones', 'Scenario 2'), 'open')
  assert.equal(P.taskStatusFor(row('2026-12-10'), tasks, 'Nobody', 'Scenario 2'), 'none')
})

// ---- focusFor with outcomes ----
const e = (sid, first, last, o) => ({ serviceResourceId: sid, firstName: first, lastName: last, title: o.title ?? 'Crew Member', roleCode: o.role, jobCount: o.res, residentialJobCount: o.res, resAjs: o.ajs,
  oneSixthOrLess: { percentage: 0.2 }, googleReviews: { percentage: 0.3 }, onsiteCancellations: { percentage: 0.05 }, nps: 0.85 })
const snap = (period, date, entries) => ({ period, period_date: date, captured_at: date + 'T23:00:00Z', entries })
const fill = Array.from({ length: 6 }, (_, i) => e('F' + i, 'Fill', 'Er' + i, { res: 30, ajs: 600 + i * 20 }))
const mk = (date, extra, period = 'last_month') => snap(period, date, [...fill, ...extra])
const snaps = [
  mk('2026-09-30', [e('L', 'Low', 'Guy', { res: 30, ajs: 420, role: 'CEL' }), e('M', 'Mgr', 'One', { res: 30, ajs: 600, title: 'Operations Manager', role: 'SSL' }), e('K', 'Lead', 'Man', { res: 30, ajs: 580, title: 'Crew Member', role: 'CSL' }), e('N', 'No', 'Role', { res: 30, ajs: 580, title: 'Crew Member' })]),
  mk('2026-10-31', [e('L', 'Low', 'Guy', { res: 30, ajs: 410, role: 'CEL' }), e('M', 'Mgr', 'One', { res: 30, ajs: 600, title: 'Operations Manager', role: 'SSL' }), e('K', 'Lead', 'Man', { res: 30, ajs: 580, title: 'Crew Member', role: 'CSL' }), e('N', 'No', 'Role', { res: 30, ajs: 580, title: 'Crew Member' })]),
  mk('2026-11-30', [e('L', 'Low', 'Guy', { res: 30, ajs: 430, role: 'CEL' }), e('M', 'Mgr', 'One', { res: 30, ajs: 300, title: 'Operations Manager', role: 'SSL' }), e('K', 'Lead', 'Man', { res: 30, ajs: 580, title: 'Crew Member', role: 'CSL' }), e('N', 'No', 'Role', { res: 30, ajs: 580, title: 'Crew Member' })]),
]
const hist = P.buildHistory(snaps)
const bench = P.teamBenchmarks(hist)
const today = new Date(2026, 11, 16)
const f = (sid, last) => P.focusFor(hist.people[sid], hist, bench, last, today)

test('roleCode drives the crew tier; managers are excluded', () => {
  assert.equal(hist.people.K.role, 'CSL')
  assert.equal(f('K').tier, 1)            // CSL with a "Crew Member" title: crew by code
  assert.equal(f('N').tier, 2)            // no code and no crew-ish title
  assert.equal(f('M').isManager, true)
  assert.equal(f('M').tier === 1, false)  // manager with SSL is not crew tier
  assert.equal(P.isCrewPerson({ title: 'Wingman' }), true)   // fallback when the row has no code
  assert.equal(P.isCrewPerson({ title: 'General Manager', role: 'CSL' }), false)
})
test('planWeek never schedules a manager as a trainee', () => {
  const cands = [{ ...f('M'), attId: 'm' }, { ...f('L'), attId: 'l' }]
  const plan = P.planWeek({ roster: [{ id: 'p1', attId: 'pd1', name: 'PD One', daysOff: [], priority: 'core' }], candidates: cands, works: () => true, dates: P.weekDates(new Date(2026, 11, 21)) })
  assert.deepEqual(plan.scenarios.map(s => s.trainee.attId), ['l'])
})
test('cooldown: no answer / skipped scenario leaves them on top; closed or better puts them under cooldown', () => {
  const base = f('L')
  assert.ok(base.redFlags.length)
  const closed = f('L', { date: '2026-12-12', scenario: base.suggested, outcome: 'closed' })
  assert.ok(closed.score < base.score)
  assert.notEqual(closed.suggested, base.suggested) // stepped up the ladder
  const stuck = f('L', { date: '2026-12-12', scenario: base.suggested, outcome: 'stuck' })
  assert.equal(stuck.suggested, base.suggested)     // same scenario again
  assert.ok(stuck.score > closed.score)
  const none = f('L', null)                         // a skipped scenario is filtered out before focusFor
  assert.equal(none.score, base.score)
})

test('scenarioImpact: last full month before vs first full month after', () => {
  const hh = { months: ['2026-08', '2026-09', '2026-10', '2026-11'], current: { key: '2026-12' } }
  const s = (ajs, jobs = 20) => ({ resAjs: ajs, resJobs: jobs })
  const person = { history: { '2026-08': s(400), '2026-09': s(430), '2026-10': s(450), '2026-11': s(520) }, current: s(540) }
  // Results come back oldest first: Sep 29, Oct 5, Nov 20, Dec 2.
  const [a, b, c, d] = P.scenarioImpact(person, hh, [{ date: '2026-10-05', scenario: '3.1' }, { date: '2026-09-29', scenario: '2' }, { date: '2026-11-20', scenario: '1' }, { date: '2026-12-02', scenario: '2' }])
  // Sep 29 + 3 days = Oct 2, and Oct 1 is not after that, so the first full month after is November.
  assert.deepEqual([a.beforeMonth, a.beforeAjs, a.afterMonth, a.afterAjs, a.delta], ['2026-08', 400, '2026-11', 520, 120])
  assert.deepEqual([b.beforeMonth, b.beforeAjs, b.afterMonth, b.afterAjs, b.delta], ['2026-09', 430, '2026-11', 520, 90])
  assert.deepEqual([c.beforeMonth, c.afterMonth, c.afterAjs, c.partial, c.delta], ['2026-10', '2026-12', 540, true, 90]) // this month so far
  assert.deepEqual([d.beforeMonth, d.afterAjs, d.delta], ['2026-11', null, null]) // too early: nothing, not $0
  const t = P.teamImpact([a, b, c, d])
  assert.equal(t.n, 3); assert.equal(t.improved, 3); assert.equal(Math.round(t.avg), 100)
})
test('scenarioImpact ignores months with too few jobs', () => {
  const hh = { months: ['2026-09', '2026-10', '2026-11'], current: null }
  const s = (ajs, jobs) => ({ resAjs: ajs, resJobs: jobs })
  const person = { history: { '2026-09': s(400, 2), '2026-10': s(430, 30), '2026-11': s(500, 3) }, current: null }
  const [r] = P.scenarioImpact(person, hh, [{ date: '2026-10-10', scenario: '2' }])
  assert.equal(r.beforeAjs, null); assert.equal(r.afterAjs, null); assert.equal(r.delta, null)
})

test('cardStats: only days up to today count; unchecked past days are missed', () => {
  const tasks = [
    { days: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-18'], completions: { '2026-12-14': 'done', '2026-12-15': 'missed' } },
    { days: ['2026-12-22'], completions: {} },
    { days: ['Monday'], completions: {} },
  ]
  assert.deepEqual(cardStats(tasks, '2026-12-16'), { due: 4, done: 1, missed: 1, open: 2, later: 2, pct: 25 })
  assert.deepEqual(cardStats([{ days: ['2026-12-22'], completions: {} }], '2026-12-16'), { due: 0, done: 0, missed: 0, open: 0, later: 1, pct: 0 })
  assert.equal(cardStats([{ days: ['2026-12-10'], completions: {} }], '2026-12-16').missed, 1)
})
test('member removal helpers', () => {
  const r = removalSummary([{ id: 'a', name: 'Sam' }], [{ memberId: 'a' }, { memberId: 'a' }, { memberId: 'b' }])
  assert.deepEqual(r, [{ id: 'a', name: 'Sam', tasks: 2 }])
  const list = [{ id: 'a', name: '  ' }, { id: 'new', name: '' }, { id: 'c', name: '', _removed: true }]
  assert.deepEqual(blankExisting(list, new Set(['a', 'c'])).map(m => m.id), ['a'])
})
test('week start parsing: date strings are local days, old ISO saves are read in Denver time', () => {
  const d = parseWeekStart('2026-12-21')
  assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate()], [2026, 11, 21])
  const old = parseWeekStart('2026-12-21T07:00:00.000Z') // Monday 00:00 in Denver
  assert.deepEqual([old.getFullYear(), old.getMonth(), old.getDate()], [2026, 11, 21])
  assert.equal(parseWeekStart('garbage'), null)
})
test('PD tasks remind at 6 AM', () => assert.equal(PD_REMINDER, '06:00'))
