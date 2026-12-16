import * as P from '../../src/pdLogic.js'
import assert from 'node:assert/strict'
const e = (sid, first, last, o) => ({ serviceResourceId: sid, firstName: first, lastName: last, title: o.title || 'Crew Leader', jobCount: o.jobs ?? o.res, residentialJobCount: o.res, resAjs: o.ajs,
  oneSixthOrLess: { percentage: o.six ?? 0.2 }, googleReviews: { percentage: o.rev ?? 0.3 }, onsiteCancellations: { percentage: o.can ?? 0.05 }, nps: o.nps ?? 0.85 })
const snap = (period, date, entries) => ({ period, period_date: date, captured_at: date + 'T23:00:00Z', entries })
// Filler crew so team quartiles exist
const filler = i => e('F' + i, 'Fill', 'Er' + i, { res: 30, ajs: 600 + i * 20, six: 0.2 + i * 0.02, rev: 0.25 + i * 0.02, can: 0.04 })
const month = (date, extra, period = 'last_month') => snap(period, date, [...Array.from({ length: 6 }, (_, i) => filler(i)), ...extra])
const snaps = [
  month('2026-09-30', [e('D', 'Drop', 'Guy', { res: 30, ajs: 720 }), e('L', 'Low', 'Guy', { res: 28, ajs: 420 }), e('S', 'Six', 'Guy', { res: 30, ajs: 650, six: 0.6 })]),
  month('2026-10-31', [e('D', 'Drop', 'Guy', { res: 28, ajs: 690 }), e('L', 'Low', 'Guy', { res: 30, ajs: 410 }), e('S', 'Six', 'Guy', { res: 30, ajs: 640, six: 0.62 })]),
  month('2026-11-30', [e('D', 'Drop', 'Guy', { res: 31, ajs: 700 }), e('L', 'Low', 'Guy', { res: 29, ajs: 450 }), e('S', 'Six', 'Guy', { res: 30, ajs: 610, six: 0.65 }),
    e('W', 'Wing', 'Man', { res: 25, ajs: 560, title: 'Wingman' }), e('T', 'Truck', 'Cap', { res: 25, ajs: 520, title: 'Truck Team Captain' })]),
  // Dec 15 = half the month. Drop Guy: 15 res jobs so far (pace ~31, same as usual) at $350.
  month('2026-12-15', [e('D', 'Drop', 'Guy', { res: 15, ajs: 350 }), e('L', 'Low', 'Guy', { res: 14, ajs: 430 }), e('S', 'Six', 'Guy', { res: 15, ajs: 600, six: 0.66 }),
    e('W', 'Wing', 'Man', { res: 12, ajs: 560, title: 'Wingman' }), e('T', 'Truck', 'Cap', { res: 12, ajs: 520, title: 'Truck Team Captain' }), e('X', 'Few', 'Jobs', { res: 2, ajs: 200 })], 'this_month'),
]
const hist = P.buildHistory(snaps)
assert.deepEqual(hist.months, ['2026-09', '2026-10', '2026-11']); assert.equal(hist.current.key, '2026-12'); assert.ok(Math.abs(hist.current.fraction - 15 / 31) < 1e-9)
const bench = P.teamBenchmarks(hist)
const f = sid => P.focusFor(hist.people[sid], hist, bench, null, new Date(2026, 11, 16))
const drop = f('D'), low = f('L'), six = f('S'), wing = f('W'), cap = f('T'), few = f('X')
console.log('drop guy:', drop.redFlags.map(r => r.text).join(' | '), '-> scenario', drop.suggested)
assert.equal(drop.redFlags[0].key, 'drop')
console.log('low guy:', low.redFlags.map(r => r.text).join(' | '))
assert.equal(low.redFlags[0].key, 'streak')
console.log('six guy:', six.issues.map(i => i.text).join(' | '), '-> scenario', six.suggested)
assert.equal(six.redFlags.length, 0); assert.ok(six.issues.some(i => i.key === 'onesixth')); assert.equal(six.suggested, '2')
assert.equal(few.hasData, false) // 2 res jobs this month and no history: not judged
// Ranking: red flags first, then Crew Leader / Wingman, then other titles
const ranked = P.rankFocus([cap, wing, six, low, drop, few])
console.log('ranked:', ranked.map(r => `${r.name}(t${r.tier},${r.score})`).join(' > '))
assert.deepEqual(ranked.slice(0, 2).map(r => r.sid).sort(), ['D', 'L'])
assert.equal(ranked.at(-1).sid, 'T') // Truck Team Captain after crew
// Same job count rule: a drop on a tiny sample doesn't count
const small = P.buildHistory([snaps[0], snaps[1], snaps[2], month('2026-12-15', [e('D', 'Drop', 'Guy', { res: 5, ajs: 350 })], 'this_month')])
assert.equal(P.focusFor(small.people.D, small, P.teamBenchmarks(small)).redFlags.length, 0)
// Cooldown + ladder step-up
const after = P.focusFor(hist.people.S, hist, bench, { date: '2026-12-10', scenario: '2' }, new Date(2026, 11, 16))
assert.equal(after.suggested, '3.1'); assert.ok(after.score < six.score)
assert.equal(P.dayStr(P.defaultPlanWeek(new Date(2026, 11, 18))), '2026-12-21') // Friday -> next week
assert.equal(P.dayStr(P.defaultPlanWeek(new Date(2026, 11, 16))), '2026-12-14') // Wednesday -> this week
console.log('scoring tests passed')

// ---------- planner ----------
const roster = [
  { id: 'blake', attId: 'a-blake', name: 'Blake', daysOff: [3, 6], priority: 'core' },
  { id: 'bennett', attId: 'a-bennett', name: 'Bennett', daysOff: [6, 0], priority: 'core' },
  { id: 'derek', attId: 'a-derek', name: 'Derek', daysOff: [1, 6], priority: 'core' },
  { id: 'kale', attId: 'a-kale', name: 'Kale', daysOff: [4, 5], priority: 'core' },
  { id: 'max', attId: 'a-max', name: 'Max', daysOff: [2, 6], priority: 'support' },
  { id: 'kyle', attId: 'a-kyle', name: 'Kyle', daysOff: [3, 6], priority: 'support' },
]
const dates = P.weekDates(new Date(2026, 11, 21))
const cands = Array.from({ length: 20 }, (_, i) => ({ attId: 'c' + i, name: 'Crew ' + i, tier: i < 2 ? 0 : 1, suggested: '2' }))
cands.unshift({ attId: 'a-kale', name: 'Kale', tier: 0, suggested: '1' }) // PD member who is also low: must not be a trainee
const works = (att, idx) => !(att === 'c0' && idx !== 2) // c0 only works Wednesday; everyone else every day
const plan = P.planWeek({ roster, candidates: cands, works, dates })
const perDay = dates.map(d => plan.scenarios.filter(s => s.date === d).length)
console.log('scenarios per day Mon..Sun:', perDay.join(' '), '| total', plan.scenarios.length)
assert.ok(perDay.every(n => n <= 2))
for (const s of plan.scenarios) {
  assert.ok(!s.pd.daysOff.includes(s.dayIdx), `${s.pd.name} on a day off`)
  assert.notEqual(s.trainee.attId, s.pd.attId)
}
assert.ok(!plan.scenarios.some(s => s.trainee.attId === 'a-kale'))
assert.equal(new Set(plan.scenarios.map(s => s.trainee.attId)).size, plan.scenarios.length) // one each
assert.ok(new Set(plan.scenarios.map(s => s.pd.id + s.date)).size === plan.scenarios.length) // PD max 1/day
const c0 = plan.scenarios.find(s => s.trainee.attId === 'c0'); assert.equal(c0?.dayIdx, 2) // placed on the day they work
const per = id => plan.scenarios.filter(s => s.pd.id === id).length
console.log('per PD:', roster.map(r => `${r.name} ${per(r.id)}`).join(', '))
for (const id of ['blake', 'bennett', 'derek', 'kale']) assert.equal(per(id), 2) // core filled first: 8 of 14 slots
assert.equal(plan.scenarios.slice(0, 8).every(s => s.pd.priority === 'core'), true)
assert.equal(new Set(plan.meetings.map(m => m.date)).size, plan.meetings.length) // one meeting a day
for (const m of plan.meetings) assert.ok(!m.pd.daysOff.includes(m.dayIdx))
console.log('meetings:', plan.meetings.map(m => `${P.DAY_NAMES[m.dayIdx]} ${m.pd.name}`).join(', '), '| short:', plan.short.map(s => `${s.pd.name} -${s.scenariosMissing}s/-${s.meetingsMissing}m`).join(', ') || 'none')
assert.equal(plan.meetings.length, 6)

// Existing entries count toward the week; past days are skipped mid-week.
const existing = [{ date: dates[0], scenario: '2', member_id: 'c5', pdRosterId: 'blake' }, { date: dates[0], scenario: '3.1', member_id: 'c6', pdRosterId: 'derek' }]
const p2 = P.planWeek({ roster, candidates: cands, works, dates, existing, todayStr: dates[2] })
assert.ok(p2.scenarios.every(s => s.date >= dates[2]))
assert.equal(p2.scenarios.filter(s => s.pd.id === 'blake').length, 1) // already had one
assert.ok(!p2.scenarios.some(s => ['c5', 'c6'].includes(s.trainee.attId)))
console.log('mid-week replan:', p2.scenarios.length, 'scenarios, short:', p2.short.map(s => `${s.pd.name} -${s.scenariosMissing}s`).join(', ') || 'none')
console.log('planner tests passed')
// Two ops rows for one person merge into one, weighted by jobs.
const two = P.buildHistory([{ period: 'this_month', period_date: '2026-12-15', captured_at: 'x', entries: [
  { serviceResourceId: 'r1', firstName: 'Blake', lastName: 'Ellis', title: 'Crew Leader', jobCount: 60, residentialJobCount: 50, resAjs: 400, npsResponseCount: 2, nps: 0.5 },
  { serviceResourceId: 'r2', firstName: 'Blake', lastName: 'Ellisttm', title: 'TTM', jobCount: 6, residentialJobCount: 5, resAjs: 1000, npsResponseCount: 0, nps: null },
] }], e => (e.firstName === 'Blake' ? 'att-blake' : null))
const bp = two.people['att-blake']
assert.equal(Object.keys(two.people).length, 1); assert.equal(bp.current.jobs, 66); assert.equal(bp.current.resJobs, 55)
assert.ok(Math.abs(bp.current.resAjs - (400 * 50 + 1000 * 5) / 55) < 1e-9); assert.equal(bp.current.title, 'Crew Leader'); assert.equal(bp.current.npsResponses, 2)
console.log('merge tests passed')
// No Sunday: Kale works Sundays, but nothing lands there.
const ps = P.planWeek({ roster, candidates: cands, works: () => true, dates: P.weekDates(new Date(2026, 11, 21)) })
assert.ok(![...ps.scenarios, ...ps.meetings].some(x => x.dayIdx === 6))
console.log('no-sunday test passed | scenarios', ps.scenarios.length, 'meetings', ps.meetings.length, '| short:', ps.short.map(s => `${s.pd.name} -${s.scenariosMissing}s/-${s.meetingsMissing}m`).join(', ') || 'none')
