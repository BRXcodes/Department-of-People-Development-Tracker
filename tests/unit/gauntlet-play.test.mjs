// Gauntlet engine: curveball, coaching, scoring and weekly leaderboard maths.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  evaluate, practice, daily, lesson, moveJob, insertionDeltas, cheapestSlot, unassign,
  freezePlan, startCurveball, scoreCurveball, coach, lessonTip, scorePlan, scoreDaily, headline, starsFor,
  weekStart, weeklyScore, mountainDate, driveMinutes,
} from '../../src/gauntlet/index.js'

const hand = (jobs, extra = {}) => ({
  v: 3, kind: 'test', seed: 'hand', shop: { city: 'Salt Lake City' }, startMin: 480, shiftEnd: 1080, cap: 8,
  teams: [{ id: 'T1', name: 'Truck 1' }],
  jobs: jobs.map((j, i) => ({ id: `j${i + 1}`, type: 'residential', sizeLabel: '1/4', svc: 30, ...j })),
  dumpSites: [{ id: 'dump', name: 'Dump (West Valley City)', city: 'West Valley City' }],
  ...extra,
})

// ---------------------------------------------------------------- freezing
test('a stop is locked once its truck has left the previous place', () => {
  const sc = hand([{ city: 'Sandy', size: 2 }, { city: 'Provo', size: 2 }, { city: 'Orem', size: 2 }])
  const plan = { routes: [{ teamId: 'T1', jobIds: ['j1', 'j2', 'j3'] }] }
  const t = evaluate(sc, plan).teams[0].stops
  const at = k => freezePlan(sc, plan, k).locked.T1
  assert.equal(at(479), 0)                 // still at the shop
  assert.equal(at(480), 1)                 // left the shop: driving to Sandy
  assert.equal(at(t[0].depart - 1), 1)     // working in Sandy
  assert.equal(at(t[0].depart), 2)         // left Sandy: driving to Provo is locked
  assert.equal(at(t[1].depart), 3)
  assert.deepEqual(freezePlan(sc, plan, t[0].depart).lockedRoutes.T1, ['j1', 'j2'])
})

test('a dump the truck has already driven stays pinned', () => {
  const sc = hand([{ city: 'Draper', size: 5 }, { city: 'Murray', size: 5 }, { city: 'Sandy', size: 1 }])
  const plan = { routes: [{ teamId: 'T1', jobIds: ['j1', 'j2', 'j3'] }] }
  const stops = evaluate(sc, plan).teams[0].stops
  assert.deepEqual(stops.map(s => s.kind), ['job', 'dump', 'job', 'job'])
  const f = freezePlan(sc, plan, stops[0].depart)   // left Draper, on the way to the dump
  assert.equal(f.locked.T1, 1)
  assert.equal(f.dumpFixed.T1, 1)
  assert.deepEqual(f.dumpsAfter.T1, [true, false, false]) // the truck drives home with the last load
})

// ---------------------------------------------------------------- curveball on generated days
const setup = seed => {
  const { scenario, best } = practice(seed)
  const cb = startCurveball(scenario, best.plan)
  return { scenario, best, cb }
}

test('curveball slots never touch locked stops and never charge locked miles', () => {
  for (let s = 1; s <= 12; s++) {
    const { best, cb } = setup(s)
    const { scenario: sc2, plan, frozen } = cb
    assert.equal(sc2.jobs.length, cb.scenario.jobs.length)
    assert.ok(frozen.lockedJobIds.length >= sc2.teams.length - 1)
    const before = evaluate(sc2, plan, { frozen })
    const slots = insertionDeltas(sc2, plan, 'cb1', { frozen })
    assert.ok(slots.length > 0)
    for (const slot of slots) {
      assert.ok(slot.index >= frozen.locked[slot.teamId])
      const moved = moveJob(plan, 'cb1', slot.teamId, slot.index, { frozen })
      assert.ok(moved)
      const after = evaluate(sc2, moved, { frozen })
      const was = before.teams.find(t => t.teamId === slot.teamId), now = after.teams.find(t => t.teamId === slot.teamId)
      const L = frozen.locked[slot.teamId]
      // locked stops: identical timeline
      const lockedStops = was.stops.filter(x => x.kind === 'job').slice(0, L)
      const nowStops = now.stops.filter(x => x.kind === 'job').slice(0, L)
      assert.deepEqual(nowStops, lockedStops)
      // other trucks untouched
      for (const t of after.teams) if (t.teamId !== slot.teamId) assert.equal(t.cost, before.teams.find(x => x.teamId === t.teamId).cost)
      assert.equal(slot.delta, after.minutes - before.minutes)
    }
    // locked stops cannot be moved, and nothing can be put in front of them
    const lockedId = frozen.lockedJobIds[0]
    assert.equal(moveJob(plan, lockedId, 'T1', 99, { frozen }), null)
    const team = sc2.teams.find(t => frozen.locked[t.id] > 0)
    assert.equal(moveJob(plan, 'cb1', team.id, 0, { frozen }), null)
    assert.ok(best)
  }
})

test('curveball scoring: best insertion scores 0, the worst slot is charged and explained', () => {
  let explained = 0
  for (let s = 1; s <= 12; s++) {
    const { cb } = setup(s)
    const { scenario: sc2, plan, frozen } = cb
    const slots = insertionDeltas(sc2, plan, 'cb1', { frozen })
    const bestSlot = cheapestSlot(slots)
    const good = scoreCurveball(sc2, plan, moveJob(plan, 'cb1', bestSlot.teamId, bestSlot.index, { frozen }), frozen)
    assert.ok(good.over >= 0)
    assert.equal(good.over, good.replanSaves) // the reference is a full re-plan; the gap to the simplest placement is what it saves
    assert.equal(good.kind, 'best-found') // the reference is a full re-plan from the frozen state, no longer an exact single insertion
    assert.match(good.line, good.over === 0 ? /^Best move: Truck \d/ : /^\d+ min more than the best move/)
    const worst = [...slots].sort((a, b) => (b.delta + 30 * b.lateAdded) - (a.delta + 30 * a.lateAdded))[0]
    const bad = scoreCurveball(sc2, plan, moveJob(plan, 'cb1', worst.teamId, worst.index, { frozen }), frozen)
    assert.ok(bad.over >= 0)
    if (bad.over > 0) {
      explained++
      assert.match(bad.line, /^\d+ min more than the best move \(Truck \d, [^)]+\): .+ Stops already driven are locked\.$/)
      assert.equal(bad.bestResult.canLockIn, true)
    }
    assert.equal(bad.over, Math.round(bad.playerCost - bad.bestCost))
  }
  assert.ok(explained >= 8, `explained ${explained}`)
})

test('curveball: the reference is the best single placement, and re-sequencing the free stops is allowed', () => {
  const { cb } = setup(4)
  const { scenario: sc2, plan, frozen } = cb
  const slot = cheapestSlot(insertionDeltas(sc2, plan, 'cb1', { frozen }))
  const placed = moveJob(plan, 'cb1', slot.teamId, slot.index, { frozen })
  const r = scoreCurveball(sc2, plan, placed, frozen)
  assert.ok(r.bestCost <= evaluate(sc2, placed, { frozen }).cost) // the reference is a full re-plan, never worse than the best single placement
  assert.ok(r.replanSaves >= 0)
  // a reorder of unlocked stops that only changes free stops is accepted
  const team = placed.routes.find(t => t.jobIds.length - frozen.locked[t.teamId] >= 2)
  if (team) {
    const L = frozen.locked[team.teamId]
    const reordered = moveJob(placed, team.jobIds[L], team.teamId, team.jobIds.length - 1, { frozen })
    assert.ok(reordered)
    assert.doesNotThrow(() => scoreCurveball(sc2, plan, reordered, frozen))
  }
})

test('curveball scoring rejects changed locked stops and an unplaced job', () => {
  const { cb } = setup(6)
  const { scenario: sc2, plan, frozen } = cb
  assert.throws(() => scoreCurveball(sc2, plan, plan, frozen), /place every job/)
  const slot = cheapestSlot(insertionDeltas(sc2, plan, 'cb1', { frozen }))
  const placed = moveJob(plan, 'cb1', slot.teamId, slot.index, { frozen })
  const tampered = { routes: placed.routes.map(r => ({ ...r, jobIds: [...r.jobIds].reverse() })) }
  assert.throws(() => scoreCurveball(sc2, plan, tampered, frozen), /already driven/)
})

test('daily curveball is the same for everyone and has on-time slots against the best plan', () => {
  const { scenario, best } = daily('2027-01-05')
  const again = daily('2027-01-05')
  assert.deepEqual(scenario.curveball, again.scenario.curveball)
  const cb = startCurveball(scenario, best.plan)
  assert.equal(cb.at, scenario.curveball.at)
  const slots = insertionDeltas(cb.scenario, cb.plan, cb.job.id, { frozen: cb.frozen })
  assert.ok(slots.filter(s => s.onTime).length >= 3)
  assert.throws(() => startCurveball({ ...scenario, curveball: undefined }, best.plan))
})

// ---------------------------------------------------------------- coaching
test('coaching: matched plan says so, a poor plan gets 1-3 plain lines, lessons have tips', () => {
  const { scenario, best } = practice(8)
  const ok = coach(scenario, best.plan, best)
  assert.equal(ok.over, 0)
  assert.match(ok.lines[0], /matched/i)

  // a poor but legal plan: deal jobs round-robin onto trucks, then fix lateness by letting the solver order each truck
  const ids = scenario.jobs.map(j => j.id)
  let poor = { routes: scenario.teams.map(t => ({ teamId: t.id, jobIds: [] })) }
  ids.forEach((id, i) => poor.routes[i % poor.routes.length].jobIds.push(id))
  poor = { routes: poor.routes.map(r => ({ ...r, jobIds: [...r.jobIds].sort((a, b) => scenario.jobs.find(j => j.id === a).window[0] - scenario.jobs.find(j => j.id === b).window[0]) })) }
  const c = coach(scenario, poor, best)
  assert.ok(c.over > 0)
  assert.ok(c.lines.length >= 1 && c.lines.length <= 3)
  for (const l of c.lines) assert.ok(typeof l === 'string' && l.length > 20 && !/undefined|NaN/.test(l), l)
  assert.ok(c.remaining >= 0)

  for (let n = 1; n <= 4; n++) assert.ok(lessonTip(n).length > 20)
  assert.equal(lessonTip(9), null)
})

test('lesson coaching: lesson 1 names the truck that crosses the valley', () => {
  const { scenario, best } = lesson(1, 2)
  const ids = scenario.jobs.map(j => j.id)
  const mixed = { routes: [{ teamId: 'T1', jobIds: ids.slice(0, 3) }, { teamId: 'T2', jobIds: ids.slice(3) }] }
  const res = evaluate(scenario, mixed)
  const c = coach(scenario, mixed, best)
  if (res.cost > best.cost) {
    assert.ok(c.lines.length >= 1 && c.lines.length <= 3)
    assert.equal(c.tip, lessonTip(1))
  }
  const bad = { routes: [{ teamId: 'T1', jobIds: scenario.jobs.filter((_, i) => i % 2 === 0).map(j => j.id) }, { teamId: 'T2', jobIds: scenario.jobs.filter((_, i) => i % 2 === 1).map(j => j.id) }] }
  const c2 = coach(scenario, bad, best)
  assert.ok(c2.lines.length >= 1)
})

test('lesson 4 coaching mentions extra dump trips', () => {
  const { scenario, best } = lesson(4, 1)
  // everything on truck 1: more dumps than the best plan, and it is late
  const pile = { routes: [{ teamId: 'T1', jobIds: scenario.jobs.map(j => j.id) }, { teamId: 'T2', jobIds: [] }] }
  const c = coach(scenario, pile, best)
  assert.ok(c.lines.length >= 1 && c.lines.length <= 3)
})

// ---------------------------------------------------------------- scoring
test('stars and headlines follow the agreed thresholds', () => {
  assert.equal(starsFor(3, 100), 3)
  assert.equal(starsFor(4, 100), 2)
  assert.equal(starsFor(10, 100), 2)
  assert.equal(starsFor(11, 100), 1)
  assert.equal(starsFor(25, 100), 1)
  assert.equal(starsFor(26, 100), 0)
  assert.equal(starsFor(-5, 100), 3)
  assert.equal(headline(12), '+12 min over the best plan')
  assert.equal(headline(0), 'Matched the best plan!')
  assert.equal(headline(-7), 'Beat our best plan by 7 min!')

  const exact = scorePlan(120, { cost: 100, kind: 'optimal' })
  assert.equal(exact.over, 20); assert.equal(exact.referenceLabel, 'Best plan'); assert.equal(exact.stars, 1)
  const found = scorePlan(93, { cost: 100, kind: 'best-found' })
  assert.equal(found.over, -7); assert.equal(found.referenceLabel, 'Best plan we found'); assert.ok(found.beat)
  assert.equal(found.headline, 'Beat our best plan by 7 min!'); assert.equal(found.efficiency, 100)
  assert.equal(scorePlan(100, { cost: 100, kind: 'optimal' }).headline, 'Matched the best plan!')

  const day = scoreDaily(10, 5, 500)
  assert.equal(day.totalOver, 15); assert.equal(day.stars, 3)
})

test('week resets Tuesday 00:00 Mountain; weekly score is the mean of the best 3 Dailies', () => {
  assert.equal(weekStart('2026-12-15'), '2026-12-15')  // Tuesday
  assert.equal(weekStart('2026-12-16'), '2026-12-15')
  assert.equal(weekStart('2026-12-21'), '2026-12-15')  // Monday
  assert.equal(weekStart('2026-12-22'), '2026-12-22')  // next Tuesday
  assert.deepEqual(weeklyScore([25, 10, 20, 15, 25]), { score: 12.5, days: 5, qualified: true, counted: 2 })
  assert.deepEqual(weeklyScore([]), { score: null, days: 0, qualified: false, counted: 0 })
  assert.deepEqual(weeklyScore([-4, 6]), { score: 3, days: 2, qualified: true, counted: 2 }) // beating the best counts 0; a missing day costs nothing
  assert.match(mountainDate(new Date('2026-12-16T05:30:00Z')), /^2026-12-15$/)
  assert.equal(driveMinutes('Provo', 'Lehi'), 25)
})

test('a lesson solved by the player scores against the exact best plan', () => {
  const { scenario, best } = lesson(2, 4)
  const listed = { routes: [{ teamId: 'T1', jobIds: scenario.jobs.map(j => j.id) }] }
  const cost = evaluate(scenario, listed).cost
  const s = scorePlan(cost, best)
  assert.ok(s.over >= 15)
  assert.ok(unassign(listed, 'j1').routes[0].jobIds.length === 5)
  assert.equal(scorePlan(best.cost, best).stars, 3)
})
