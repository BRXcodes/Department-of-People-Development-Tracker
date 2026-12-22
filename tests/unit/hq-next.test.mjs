import test from 'node:test'
import assert from 'node:assert/strict'
import { buildNeeds, splitNeeds, headlineParts, staleList, MAX_STALE_PER_DAY } from '../../src/hqBrief.js'
import { streakDays, attPoints, weekProgress, toDayStr, todayStart } from '../../src/hqLogic.js'
import { monthlyTakeaway, weekdayTakeaway, topTakeaway, timeAgo } from '../../src/hqInsights.js'

const emp = (id, color = 'yellow', extra = {}) => ({ id, name: `P ${id}`, color, score: 10, risk: [], tasks: { missed30: 0 }, ...extra })
const dayOffset = n => { const d = todayStart(); d.setDate(d.getDate() + n); return toDayStr(d) }

test('six yellow people with no logs: 0 urgent, only 3 stale rows', () => {
  const emps = Array.from({ length: 6 }, (_, i) => emp(`y${i}`))
  const stale = staleList(emps, () => 99)
  const rows = buildNeeds({ stale })
  const s = splitNeeds(rows)
  assert.equal(rows.length, MAX_STALE_PER_DAY)
  assert.equal(s.urgent.length, 0)
  assert.equal(s.checkin.length, 3)
})
test('critical and due follow-up are urgent; stale ones are check-ins', () => {
  const crit = emp('c', 'red', { attColor: 'red', attPts: 9, safetyColor: 'green' })
  const fu = emp('f', 'yellow')
  const emps = [emp('y1'), emp('y2'), emp('y3'), emp('y4')]
  const rows = buildNeeds({
    critical: [crit], followUps: [{ log: { id: 'l' }, emp: fu, days: 1 }], stale: staleList(emps, () => null),
  })
  const { urgent, checkin } = splitNeeds(rows)
  assert.deepEqual(urgent.map(r => r.emp.id).sort(), ['c', 'f'])
  assert.equal(checkin.length, 3)
  assert.deepEqual(headlineParts({ urgent, checkin }), { title: '2 people need you today', sub: 'plus 3 check-ins' })
})
test('tasks due today alone is a check-in', () => {
  const rows = buildNeeds({ dueToday: [{ emp: emp('a', 'green'), open: [{}] }] })
  const s = splitNeeds(rows)
  assert.equal(s.urgent.length, 0)
  assert.equal(s.checkin.length, 1)
  assert.deepEqual(headlineParts(s), { title: 'Nothing urgent', sub: '1 check-in if you have time' })
})
test('near limit alone is a check-in, pd flag is yellow check-in', () => {
  const e = emp('n', 'yellow', { risk: ['1 pt from Critical attendance'] })
  const rows = buildNeeds({ nearLimit: [e], pdFlags: [{ emp: emp('p', 'green'), text: 'Res AJS under $494 three months running' }] })
  assert.equal(splitNeeds(rows).urgent.length, 0)
  assert.equal(rows.find(r => r.emp.id === 'p').reasons[0].tone, 'yellow')
})
test('headline with nothing', () => {
  assert.deepEqual(headlineParts({ urgent: [], checkin: [] }), { title: "You're all caught up", sub: '' })
})
test('stale thresholds: red 14 days, yellow 30, green never; red first', () => {
  const list = staleList([emp('y', 'yellow', { lastCoaching: 'a' }), emp('r', 'red', { lastCoaching: 'b' }), emp('g', 'green'), emp('y2', 'yellow', { lastCoaching: 'c' })],
    d => ({ a: 20, b: 15, c: 40 }[d]))
  assert.deepEqual(list.map(x => x.emp.id), ['r', 'y2'])
})

test('streakDays ignores future-dated incidents', () => {
  assert.equal(streakDays([{ date: dayOffset(10) }]), Infinity)
  assert.equal(streakDays([{ date: dayOffset(10) }, { date: dayOffset(-5) }]), 5)
  assert.equal(streakDays([]), Infinity)
})
test('attPoints uses stored points first', () => {
  assert.equal(attPoints([{ type: 'late', points: 3 }, { type: 'ncns' }, { type: 'weird' }]), 13)
})
test('weekProgress counts only days up to today', () => {
  const mon = new Date(2026, 11, 14) // Monday
  const wed = new Date(2026, 11, 16)
  const tasks = [
    { days: ['2026-12-14', '2026-12-16', '2026-12-18'], completions: { '2026-12-14': 'done', '2026-12-16': 'missed' } },
    { days: ['2026-12-01'], completions: {} },
  ]
  assert.deepEqual(weekProgress(tasks, wed), { tasksThisWeek: 1, dueSoFar: 2, done: 1, missed: 1, pct: 50 })
  assert.equal(weekProgress(tasks, new Date(2026, 11, 13)).pct, null) // Sunday before: nothing this week yet
  assert.equal(weekProgress(tasks, mon).dueSoFar, 1)
})

test('insight takeaways', () => {
  assert.equal(monthlyTakeaway([{ label: 'Nov', count: 5 }, { label: 'Dec', count: 2 }]), '2 incidents this month vs 5 in Nov.')
  assert.equal(monthlyTakeaway([{ label: 'Nov', count: 0 }, { label: 'Dec', count: 0 }]), 'No incidents the last two months.')
  const wd = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label, i) => ({ label, count: i === 0 ? 4 : 1 }))
  assert.equal(weekdayTakeaway(wd), 'Mondays have 40% of attendance incidents.')
  assert.equal(weekdayTakeaway(wd.map(d => ({ ...d, count: 1 }))), 'No single weekday stands out.')
  assert.equal(weekdayTakeaway(wd.map(d => ({ ...d, count: 0 }))), '')
  assert.equal(topTakeaway([['Sam Lee', 4]], 11), 'Sam has 4 of 11 incidents.')
  assert.equal(topTakeaway([], 0), '')
})
test('timeAgo', () => {
  const now = 1_000_000_000
  assert.equal(timeAgo(now - 10000, now), 'just now')
  assert.equal(timeAgo(now - 120000, now), '2m ago')
  assert.equal(timeAgo(now - 3 * 3600000, now), '3h ago')
  assert.equal(timeAgo(0, now), 'never')
})
