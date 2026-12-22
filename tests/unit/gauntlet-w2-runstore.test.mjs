import test from 'node:test'
import assert from 'node:assert/strict'
import { daily, evaluate, startCurveball, SCENARIO_VERSION } from '../../src/gauntlet/index.js'
import { encodeRun, decodeRun, hasProgress } from '../../src/gauntlet/runStore.js'
import { validDailyCache } from '../../src/gauntlet/dailyCache.js'
import { buildDaily } from '../../src/gauntlet/buildDaily.js'
const { scenario, best } = daily('2026-12-22')
const who = 'Sam Lee'
const plan = best.plan
test('round trip keeps the plan and its cost, and stays small', () => {
  const txt = encodeRun(scenario, 'daily', { stage: 'plan', plan }, who)
  const s = decodeRun(scenario, 'daily', txt, who)
  assert.equal(evaluate(scenario, s.plan).cost, best.cost)
  assert.ok(txt.length < 2000, 'size ' + txt.length)
  assert.equal(hasProgress(s), true)
})
test('the same player matches through case and spaces, another player does not', () => {
  const txt = encodeRun(scenario, 'daily', { stage: 'plan', plan }, who)
  assert.ok(decodeRun(scenario, 'daily', txt, ' sam  LEE '))
  assert.equal(decodeRun(scenario, 'daily', txt, 'Ana Ruiz'), null)
})
test('rejects other day, other mode, junk, stale, unknown job, duplicate job', () => {
  const txt = encodeRun(scenario, 'daily', { stage: 'plan', plan }, who)
  assert.equal(decodeRun(daily('2026-12-23').scenario, 'daily', txt, who), null)
  assert.equal(decodeRun(scenario, 'practice', txt, who), null)
  assert.equal(decodeRun(scenario, 'daily', '{nope', who), null)
  assert.equal(decodeRun(scenario, 'daily', null, who), null)
  assert.equal(decodeRun(scenario, 'daily', txt, who, Date.now() + 40 * 3600e3), null)
  const bad = JSON.parse(txt); bad.plan.routes[0].jobIds.push('zzz'); assert.equal(decodeRun(scenario, 'daily', JSON.stringify(bad), who), null)
  const dup = JSON.parse(txt); dup.plan.routes[1].jobIds.push(dup.plan.routes[0].jobIds[0]); assert.equal(decodeRun(scenario, 'daily', JSON.stringify(dup), who), null)
  const ver = JSON.parse(txt); ver.sv = 99; assert.equal(decodeRun(scenario, 'daily', JSON.stringify(ver), who), null)
})
test('curveball stage needs the locked plan and accepts the curveball job in the live plan', () => {
  assert.equal(decodeRun(scenario, 'daily', encodeRun(scenario, 'daily', { stage: 'curve', plan }, who), who), null)
  const cb = startCurveball(scenario, plan)
  const cbId = cb.job.id
  const cur = { routes: cb.plan.routes.map((r, i) => ({ ...r, jobIds: i === 0 ? [...r.jobIds, cbId] : r.jobIds })) }
  const s = decodeRun(scenario, 'daily', encodeRun(scenario, 'daily', { stage: 'curve', plan, lockedPlan: plan, curvePlan: cur }, who), who)
  assert.equal(s.stage, 'curve')
  assert.ok(s.curvePlan.routes[0].jobIds.includes(cbId))
  const wrong = { routes: cur.routes.map((r, i) => (i === 1 ? { ...r, jobIds: [...r.jobIds, 'nope'] } : r)) }
  assert.equal(decodeRun(scenario, 'daily', encodeRun(scenario, 'daily', { stage: 'curve', plan, lockedPlan: plan, curvePlan: wrong }, who), who), null)
})
test('an empty plan has no progress to resume', () => {
  const empty = { routes: scenario.teams.map(t => ({ teamId: t.id, jobIds: [] })) }
  const s = decodeRun(scenario, 'daily', encodeRun(scenario, 'daily', { stage: 'plan', plan: empty }, who), who)
  assert.equal(hasProgress(s), false)
})
test('daily cache check accepts a real Daily and rejects damaged ones', () => {
  const ok = { v: SCENARIO_VERSION, day: '2026-12-22', scenario, best }
  assert.equal(validDailyCache(ok, '2026-12-22', SCENARIO_VERSION), true)
  assert.equal(validDailyCache(ok, '2026-12-23', SCENARIO_VERSION), false)
  assert.equal(validDailyCache(ok, '2026-12-22', SCENARIO_VERSION + 1), false)
  for (const bad of [null, 5, {}, { ...ok, scenario: { ...scenario, jobs: [] } }, { ...ok, scenario: { ...scenario, jobs: [{ id: 1 }] } }, { ...ok, best: { cost: 'x' } },
    { ...ok, best: { ...best, result: null } }, { ...ok, scenario: { ...scenario, dumpSites: [] } }]) assert.equal(validDailyCache(bad, '2026-12-22', SCENARIO_VERSION), false)
})
test('buildDaily falls back to the main thread when there is no Worker, and gives the same Daily', async () => {
  const r = await buildDaily('2026-12-22').promise
  assert.equal(r.day, '2026-12-22')
  assert.equal(r.best.cost, best.cost)
  assert.deepEqual(r.scenario.jobs.map(j => j.id), scenario.jobs.map(j => j.id))
})
test('buildDaily cancel stops the fallback from resolving', async () => {
  const job = buildDaily('2026-12-22')
  job.cancel()
  const r = await Promise.race([job.promise.then(() => 'resolved'), new Promise(res => setTimeout(() => res('quiet'), 400))])
  assert.equal(r, 'quiet')
})
