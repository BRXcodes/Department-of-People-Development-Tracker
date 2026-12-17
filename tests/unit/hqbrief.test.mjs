import assert from 'node:assert/strict'
import { buildNeeds, headlineText, plural } from '../../src/hqBrief.js'

const ann = { id: 'a', name: 'Ann Test', score: 5, risk: ['2 pts from Critical attendance'], tasks: { missed30: 2 } }
const bo = { id: 'b', name: 'Bo Sample', score: 1, risk: [], tasks: { missed30: 0 } }
const cy = { id: 'c', name: 'Cy Demo', score: 3, risk: ['Seatbelt 2/3: next one is termination'], tasks: { missed30: 0 } }

const needs = buildNeeds({
  followUps: [{ log: { id: 'l1', title: 'x' }, emp: bo, days: -2 }],
  nearLimit: [ann, cy],
  missedTasks: [ann],
  stale: [{ emp: bo, days: null }, { emp: ann, days: 45 }],
  dueToday: [{ emp: bo, open: [{}, {}] }],
})

assert.equal(needs.length, 3, 'one row per person')
assert.equal(needs[0].emp.id, 'b', 'late follow-up ranks first')
assert.equal(needs[0].primary.type, 'resolve')
assert.equal(needs[0].reasons[0].text, 'Follow-up 2 days late')
assert.deepEqual(needs[0].reasons.map(r => r.tone), ['red', 'yellow', 'blue'])
const a = needs.find(n => n.emp.id === 'a')
assert.equal(a.primary.type, 'coach')
assert.equal(a.primary.title, 'Warning conversation with Ann Test')
assert.equal(a.reasons[0].text, '2 pts from Critical')
assert.ok(a.reasons.some(r => r.text === '2 missed tasks this month'))
assert.ok(needs.find(n => n.emp.id === 'c').reasons[0].text.includes('next one is termination'))

assert.deepEqual(buildNeeds({}), [])
assert.equal(headlineText(0), "You're all caught up")
assert.equal(headlineText(1), '1 person needs you today')
assert.equal(headlineText(5), '5 people need you today')
assert.equal(plural(1, 'day'), '1 day')
assert.equal(plural(2, 'day'), '2 days')
console.log('hqbrief tests passed')
// Critical people come first with a red reason (review fix)
{
  const { buildNeeds } = await import('../../src/hqBrief.js')
  const crit = { id: 'c', name: 'Casey Quinn', attColor: 'red', safetyColor: 'green', attPts: 8, maxClip: 0, score: 90 }
  const other = { id: 'o', name: 'Avery Lane', score: 40 }
  const rows = buildNeeds({ critical: [crit], stale: [{ emp: crit, days: null }, { emp: other, days: null }], nearLimit: [], followUps: [], missedTasks: [], dueToday: [] })
  assert.equal(rows[0].emp.id, 'c'); assert.equal(rows[0].tone, 'red')
  assert.equal(rows[0].reasons[0].text, 'At the attendance limit: 8 points')
  assert.equal(rows[0].primary.title, 'Critical: conversation with Casey Quinn')
  console.log('critical-first ok')
}
