import test from 'node:test'
import assert from 'node:assert/strict'
import * as P from '../../src/pdLogic.js'
import { parseWeekStart } from '../../src/store.js'
import { removalSummary, blankExisting } from '../../src/membersLogic.js'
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
test('week start parsing: date strings are local days, old ISO saves are read in Denver time', () => {
  const d = parseWeekStart('2026-12-21')
  assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate()], [2026, 11, 21])
  const old = parseWeekStart('2026-12-21T07:00:00.000Z') // Monday 00:00 in Denver
  assert.deepEqual([old.getFullYear(), old.getMonth(), old.getDate()], [2026, 11, 21])
  assert.equal(parseWeekStart('garbage'), null)
})
test('PD tasks remind at 6 AM', () => assert.equal(PD_REMINDER, '06:00'))
test('countedScenario: skipped scenarios do not reset the cooldown', () => {
  assert.equal(P.countedScenario(row('2026-12-10'), 'missed'), null)   // marked missed on the board
  assert.equal(P.countedScenario(row('2026-12-10'), 'open'), null)     // never touched
  assert.deepEqual(P.countedScenario(row('2026-12-10'), 'done'), { date: '2026-12-10', scenario: '2' })
  assert.deepEqual(P.countedScenario(row('2026-12-10'), 'none'), { date: '2026-12-10', scenario: '2' }) // task cleared by New Week: benefit of the doubt
})
test('lastScenarioFor: newest counted one, ignores meetings, future dates and other people', () => {
  const rows = [row('2026-12-14', '3.1'), row('2026-12-08', '2'), { ...row('2026-12-15', 'Morning Meeting'), member_id: 'T' }, { ...row('2026-12-12'), member_id: 'X' }, row('2026-12-30', '1')]
  const statusOf = r => (r.date === '2026-12-14' ? 'missed' : 'done')
  assert.deepEqual(P.lastScenarioFor('T', rows, statusOf, '2026-12-16'), { date: '2026-12-08', scenario: '2' }) // the Dec 14 one was missed, so Dec 8 stands
  assert.equal(P.lastScenarioFor('T', rows, () => 'open', '2026-12-16'), null)
})
test('cooldown: a scenario that really happened puts them under cooldown and steps up the ladder', () => {
  const base = f('L')
  assert.ok(base.redFlags.length)
  const done = f('L', { date: '2026-12-12', scenario: base.suggested })
  assert.ok(done.score < base.score)
  assert.notEqual(done.suggested, base.suggested)
  assert.equal(f('L', null).score, base.score) // a skipped scenario is filtered out before focusFor
})
test('member removal helpers', () => {
  const r = removalSummary([{ id: 'a', name: 'Sam' }], [{ memberId: 'a' }, { memberId: 'a' }, { memberId: 'b' }])
  assert.deepEqual(r, [{ id: 'a', name: 'Sam', tasks: 2 }])
  const list = [{ id: 'a', name: '  ' }, { id: 'new', name: '' }, { id: 'c', name: '', _removed: true }]
  assert.deepEqual(blankExisting(list, new Set(['a', 'c'])).map(m => m.id), ['a'])
})
