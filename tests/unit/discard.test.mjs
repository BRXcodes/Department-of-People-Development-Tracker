import { weekPlanItems, PD_TASK_NAME } from '../../src/pdLogic.js'
import assert from 'node:assert/strict'
const dates = ['2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-19','2026-12-20']
const r = weekPlanItems({
  dates, boardIds: ['pd1', 'pd2'],
  schedule: [{ id: 's1', date: '2026-12-16' }, { id: 's2', date: '2026-12-21' }, { id: 's3', date: '2026-12-14' }],
  tasks: [
    { id: 't1', memberId: 'pd1', name: 'Scenario 2 — Dylan', days: ['2026-12-16'] },
    { id: 't2', memberId: 'pd2', name: 'Morning Meeting Training', days: ['2026-12-18'] },
    { id: 't3', memberId: 'pd1', name: 'Clean the shop', days: ['2026-12-16'] },          // not a PD plan task
    { id: 't4', memberId: 'ops', name: 'Scenario 2 — Someone', days: ['2026-12-16'] },     // other board
    { id: 't5', memberId: 'pd1', name: 'Scenario 1 — Liam', days: ['2026-12-19', '2026-12-22'] }, // spills into next week
    { id: 't6', memberId: 'pd2', name: 'BTL 3.3 — Owen', days: ['2026-12-20'] },
  ],
  dayPlans: [{ day: '2026-12-18', plan: { routes: [{ id: 'a' }] } }, { day: '2026-12-19', plan: { routes: [] } }, { day: '2026-12-22', plan: { routes: [{}] } }],
})
assert.deepEqual(r.schedule.map(x => x.id), ['s1', 's3'])
assert.deepEqual(r.tasks.map(x => x.id), ['t1', 't2', 't6'])
assert.deepEqual(r.dayPlans.map(x => x.day), ['2026-12-18'])
assert.ok(PD_TASK_NAME.test('Raffle BTL — X') && !PD_TASK_NAME.test('Sweep'))
console.log('discard tests pass')
