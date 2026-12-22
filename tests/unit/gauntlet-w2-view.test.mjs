import test from 'node:test'
import assert from 'node:assert/strict'
import { daily, lesson, evaluate, emptyPlan, startCurveball, timeLabel } from '../../src/gauntlet/index.js'
import { buildTimeline, blockLabel, truckAt, progressAt, stepTimes } from '../../src/gauntlet/timeline.js'
import { MAP_LAYERS, ROADS, lakePath, arrowAt, clampPt } from '../../src/gauntlet/mapLayers.js'
import { MAP_W, MAP_H } from '../../src/gauntlet/mapLogic.js'
import { shouldShowTips, nextTip, TIP_STEPS } from '../../src/gauntlet/tips.js'
const { scenario, best } = daily('2026-12-22')
const tl = buildTimeline(scenario, best.result)
test('timeline: blocks are in order, never overlap, and service blocks match the engine', () => {
  for (const r of tl.rows) {
    let end = -1
    for (const b of r.blocks) { assert.ok(b.to >= b.from, 'negative block'); assert.ok(b.from >= end - 1e-9, `overlap ${b.kind} ${b.from} < ${end}`); end = b.to }
    const tr = best.result.teams.find(t => t.teamId === r.teamId)
    const jobs = r.blocks.filter(b => b.kind === 'service')
    assert.equal(jobs.length, tr.stops.filter(s => s.kind === 'job').length)
    assert.equal(r.finish, tr.stops.length ? tr.finish : scenario.startMin)
    assert.equal(r.wait, tr.wait || 0)
  }
})
test('timeline: drive + wait + dump + service minutes add up to the truck day', () => {
  for (const r of tl.rows.filter(x => x.blocks.length)) {
    const total = r.blocks.reduce((n, b) => n + (b.to - b.from), 0)
    assert.equal(total, r.finish - scenario.startMin)
  }
})
test('timeline: axis covers the shift and whole hours, late blocks carry late minutes', () => {
  assert.ok(tl.start <= scenario.startMin && tl.end >= scenario.shiftEnd)
  assert.equal(tl.start % 60, 0); assert.equal(tl.end % 60, 0)
  const sc = lesson(3, 5)
  const bad = { routes: sc.scenario.teams.map((t, i) => ({ teamId: t.id, jobIds: i === 0 ? sc.scenario.jobs.map(j => j.id).reverse() : [] })) }
  const t2 = buildTimeline(sc.scenario, evaluate(sc.scenario, bad))
  assert.ok(t2.rows[0].blocks.some(b => b.kind === 'service' && b.late > 0) || t2.rows[0].late === 0)
})
test('timeline: empty plan gives rows without blocks; labels are spoken text', () => {
  const t = buildTimeline(scenario, evaluate(scenario, emptyPlan(scenario)))
  assert.ok(t.rows.every(r => r.blocks.length === 0))
  const r = tl.rows.find(x => x.blocks.length)
  for (const b of r.blocks) assert.match(blockLabel(r, b, timeLabel), /Truck \d/)
})
test('timeline: curveball plan with frozen miles still lays out without overlap', () => {
  const cb = startCurveball(scenario, best.plan)
  const res = evaluate(cb.scenario, cb.plan, { frozen: cb.frozen })
  const t = buildTimeline(cb.scenario, res)
  for (const r of t.rows) { let end = -1; for (const b of r.blocks) { assert.ok(b.from >= end - 1e-9); end = b.to } }
})
test('truckAt: at the shop before the first block, moves between cities during a drive, at the job while serving', () => {
  const row = tl.rows.find(x => x.blocks[0]?.kind === 'drive')
  assert.ok(row, 'a truck that starts with a drive')
  assert.equal(truckAt(row, scenario, tl.start).state, 'drive')
  assert.equal(truckAt(row, scenario, row.blocks[0].from - 5).state, 'home')
  const drive = row.blocks.find(b => b.kind === 'drive')
  const mid = truckAt(row, scenario, (drive.from + drive.to) / 2)
  assert.equal(mid.state, 'drive')
  const job = row.blocks.find(b => b.kind === 'service')
  const at = truckAt(row, scenario, job.from + 1)
  assert.equal(at.state, 'at'); assert.equal(at.jobId, job.jobId)
  assert.equal(truckAt(row, scenario, tl.end + 100).state, 'home')
})
test('progressAt and stepTimes', () => {
  const none = progressAt(tl, tl.start), all = progressAt(tl, tl.end)
  assert.equal(none.done.size, 0)
  assert.equal(all.done.size, scenario.jobs.length)
  const steps = stepTimes(tl)
  assert.deepEqual(steps, [...steps].sort((a, b) => a - b))
  assert.equal(new Set(steps).size, steps.length)
  assert.equal(steps[0], tl.start)
})
test('map layers stay inside the map, arrows point along the leg', () => {
  const nums = d => [...d.matchAll(/(-?\d+\.?\d*),(-?\d+\.?\d*)/g)].map(m => [+m[1], +m[2]])
  for (const [k, d] of Object.entries(MAP_LAYERS)) for (const [x, y] of nums(d)) assert.ok(x >= 0 && x <= MAP_W && y >= 0 && y <= MAP_H, `${k} ${x},${y}`)
  for (const [x, y] of nums(lakePath())) assert.ok(x >= 0 && x <= MAP_W && y >= 0 && y <= MAP_H)
  assert.ok(ROADS.length >= 4 && ROADS.every(r => r.d && r.label))
  assert.deepEqual(clampPt([-5, 9999]), [0, MAP_H])
  const a = arrowAt([0, 0], [100, 0])
  assert.equal(a.length, 3); assert.ok(a[0][0] > 60 && a[0][1] === 0)
  assert.equal(arrowAt([0, 0], [4, 0]), null)
})
test('coach marks show only on a first Lesson 1 or Practice run', () => {
  assert.equal(shouldShowTips(false, { lesson: { n: 1 } }, 'lesson'), true)
  assert.equal(shouldShowTips(false, { lesson: { n: 2 } }, 'lesson'), false)
  assert.equal(shouldShowTips(false, {}, 'practice'), true)
  assert.equal(shouldShowTips(true, {}, 'practice'), false)
  assert.equal(shouldShowTips(false, { kind: 'daily' }, 'daily'), false)
  assert.equal(TIP_STEPS.length, 3)
  assert.equal(nextTip(0), 1); assert.equal(nextTip(2), -1)
})
