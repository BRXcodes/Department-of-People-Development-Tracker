// Gauntlet 3.0 engine work: weekday-shaped Daily, big loads (TP and bigger), canyon storm, multi-start solver,
// full-replan curveball reference, sequential tagged coaching, lessons 5-8. Player names in tests are made up.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  evaluate, daily, practice, lesson, coach, moveJob, cheapestSlot, insertionDeltas, startCurveball, scoreCurveball,
  canLockIn, driveMinutes, legMinutes, CITIES, LESSON_TITLES, LESSON_NUMBERS, LESSON_PASS, WEEKDAY_SHAPE, CITY_WEIGHT,
  dayShape, dayCondition, weekdayOf, CANYON_STORM, tpEighths, midTrips, solveScenario,
} from '../../src/gauntlet/index.js'
import { lessonPassed, makeDay } from '../../src/gauntlet/generate.js'
import { compile, evalRoute } from '../../src/gauntlet/engine.js'
import { solveMulti } from '../../src/gauntlet/solve.js'
import { SKILLS } from '../../src/gauntlet/coach.js'
import { TP_PRICES, PRICE_MIX } from '../../src/gauntlet/data.js'
import { rng } from '../../src/gauntlet/rng.js'

const SHOP = 'Salt Lake City'
const hand = (jobs, teams = 1, extra = {}) => ({
  v: 4, kind: 'practice', seed: 'hand', franchise: 'slc', shop: { city: SHOP }, startMin: 480, shiftEnd: 1080, cap: 8,
  teams: Array.from({ length: teams }, (_, i) => ({ id: `T${i + 1}`, name: `Truck ${i + 1}` })),
  jobs: jobs.map((j, i) => ({ id: `j${i + 1}`, type: 'residential', svc: Math.round(15 + 8 * j.size), ...j })),
  dumpSites: [{ id: 'dump', name: 'Dump (West Valley City)', city: 'West Valley City', estimated: true }], ...extra,
})
const one = (...ids) => ({ routes: [{ teamId: 'T1', jobIds: ids }] })

// ---------------------------------------------------------------- 1. weekday-shaped Daily
test('weekday shape: trucks and jobs per team come from the real weekday and stay in 3.6-5.3 jobs per team', () => {
  assert.equal(WEEKDAY_SHAPE.length, 7)
  for (const [w, s] of WEEKDAY_SHAPE.entries()) assert.ok(s.perTeam >= 3.6 && s.perTeam <= 5.3 + 0.1 && s.teams >= 3 && s.teams <= 6, `weekday ${w}`)
  assert.deepEqual(WEEKDAY_SHAPE.map(s => s.teams), [3, 6, 5, 5, 5, 6, 5]) // Sun..Sat
  assert.equal(weekdayOf('2026-12-16'), 3) // Wednesday
  assert.equal(weekdayOf('2026-12-20'), 0)
  assert.equal(weekdayOf('not a date'), null)
  const seen = new Set()
  for (let i = 0; i < 7; i++) {
    const date = `2027-04-${String(4 + i).padStart(2, '0')}` // 4 April 2027 is a Sunday
    const shape = dayShape(date)
    assert.equal(shape.weekday, i)
    const { scenario } = daily(date)
    assert.equal(scenario.teams.length, shape.teams)
    const perTeam = scenario.jobs.length / scenario.teams.length
    assert.ok(perTeam >= 3.3 && perTeam <= 5.8, `${date}: ${perTeam} jobs per truck`)
    seen.add(scenario.teams.length)
  }
  assert.ok(seen.size >= 3)
})
test('the Daily is the same for everyone and keeps its invariants on every weekday', () => {
  for (let i = 0; i < 7; i++) {
    const date = `2027-05-${String(2 + i).padStart(2, '0')}`
    const a = daily(date), b = daily(date)
    assert.deepEqual(a, b)
    const { scenario, best } = a
    assert.equal(best.result.totals.late, 0)
    assert.ok(best.result.teams.every(t => t.jobCount >= 1 && t.jobCount <= 9))
    assert.ok(canLockIn(scenario, best.plan))
    assert.ok(scenario.curveball && scenario.curveball.job.id === 'cb1')
    assert.deepEqual(JSON.parse(JSON.stringify(a)), a)
  }
})
test('real mixes are baked in at city level only: city weights, price mix, TP prices', () => {
  for (const c of Object.keys(CITY_WEIGHT)) assert.ok(CITIES.includes(c), c)
  assert.equal(Object.keys(CITY_WEIGHT).length, 23)
  assert.ok(CITY_WEIGHT['Salt Lake City'] > CITY_WEIGHT.Murray)
  for (const k of ['residential', 'commercial']) {
    assert.ok(Math.abs(Object.values(PRICE_MIX[k]).reduce((a, b) => a + b, 0) - 1) < 0.02, k)
    assert.equal(TP_PRICES[k].length, 10)
    assert.ok(TP_PRICES[k].every(p => p >= 824))
  }
})
test('TP is about 13% of generated jobs and about a third of those need more than two loads', () => {
  let jobs = 0, tp = 0, big = 0, multi = 0, commercial = 0
  for (let i = 0; i < 50; i++) {
    const date = new Date(Date.UTC(2027, 5, 1 + i)).toISOString().slice(0, 10)
    const { scenario } = makeDay(`daily-${date}`, { starts: 1, iters: 0, curveball: false })
    for (const j of scenario.jobs) {
      jobs++
      if (j.type === 'commercial') commercial++
      if (j.sizeLabel === 'TP') {
        tp++
        assert.ok(j.size >= 9.5 && j.size <= 20 && j.price >= 824)
        assert.equal(j.loads, Math.ceil(j.size / 8))
        if (j.size > 16) big++
        if (j.size > 8) multi++
      }
    }
  }
  assert.equal(tp, multi)
  assert.ok(tp / jobs > 0.09 && tp / jobs < 0.18, `TP share ${tp / jobs}`)
  assert.ok(big / tp > 0.18 && big / tp < 0.45, `bigger than two loads: ${big}/${tp}`)
  assert.ok(commercial / jobs > 0.07 && commercial / jobs < 0.22, `commercial ${commercial / jobs}`)
})
test('tpEighths: $824 is 9.5/8, under $1,500 is one or two loads, $1,500 and up is three', () => {
  assert.equal(tpEighths(824), 9.5)
  assert.ok(tpEighths(1499) <= 16)
  assert.ok(tpEighths(1500) > 16)
  assert.equal(tpEighths(5900), 20)
  for (let p = 824; p < 4000; p += 37) assert.ok(tpEighths(p) <= tpEighths(p + 37))
})

// ---------------------------------------------------------------- 1b. multi-trip jobs in the engine
test('a job of two loads makes one mid-job dump trip, a job of three loads makes two', () => {
  assert.equal(midTrips(8), 0); assert.equal(midTrips(9.5), 1); assert.equal(midTrips(16), 1); assert.equal(midTrips(16.5), 2); assert.equal(midTrips(20), 2)
  const dl = driveMinutes('Draper', 'West Valley City')
  for (const [size, trips, left] of [[9.5, 1, 1.5], [16, 1, 8], [20, 2, 4]]) {
    const svc = Math.round(15 + 8 * size)
    const sc = hand([{ city: 'Draper', size, sizeLabel: 'TP', svc }])
    const T = evaluate(sc, one('j1')).teams[0]
    assert.deepEqual(T.stops.map(s => s.kind + (s.midJob ? ':mid' : '')), ['job', ...Array(trips).fill('dump:mid')])
    assert.equal(T.stops[0].load, left)
    assert.equal(T.dumps, trips)
    assert.equal(T.finish, 480 + driveMinutes(SHOP, 'Draper') + svc + trips * (2 * dl + 20) + driveMinutes('Draper', SHOP))
    // mid-job dumps fall inside the job, in order
    const mids = T.stops.filter(s => s.midJob)
    mids.forEach((m, i) => { assert.ok(m.arrive > T.stops[0].start && (i === 0 || m.arrive > mids[i - 1].depart)) })
  }
})
test('a 20/8 job leaves 4/8 on board: one more 4/8 job fits without a dump, a 5/8 job needs one', () => {
  const svc = Math.round(15 + 8 * 20)
  const fits = evaluate(hand([{ city: 'Draper', size: 20, svc }, { city: 'Sandy', size: 4 }]), one('j1', 'j2'))
  assert.equal(fits.totals.dumps, 2)
  const over = evaluate(hand([{ city: 'Draper', size: 20, svc }, { city: 'Sandy', size: 5 }]), one('j1', 'j2'))
  assert.equal(over.totals.dumps, 3)
})
test('the solver handles three-load jobs: best plans on days with them are on time and complete', () => {
  let seenBig = 0
  for (let i = 0; i < 12; i++) {
    const { scenario, best } = daily(`2027-08-${String(1 + i).padStart(2, '0')}`)
    if (scenario.jobs.some(j => j.size > 16)) seenBig++
    assert.equal(best.result.totals.late, 0)
    assert.equal(best.result.unassigned.length, 0)
  }
  assert.ok(seenBig >= 1)
})

// ---------------------------------------------------------------- 5. canyon storm
test('the canyon storm: about 1 Daily in 8, seeded, and it shows on the generated day', () => {
  let storms = 0
  const N = 800
  for (let i = 0; i < N; i++) {
    const date = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)
    const c = dayCondition(date)
    assert.deepEqual(c, dayCondition(date))
    if (c) { storms++; assert.equal(c.id, 'canyon-storm'); assert.equal(c.mult, 1.6); assert.ok(c.label && c.note) }
  }
  assert.ok(storms / N > 0.09 && storms / N < 0.16, `storm rate ${storms / N}`)
  assert.equal(CANYON_STORM.mult, 1.6)
})
test('a storm Daily carries day.condition, has canyon jobs, and the engine slows only canyon legs', () => {
  let date = null
  for (let i = 0; i < 200 && !date; i++) { const d = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10); if (dayCondition(d)) date = d }
  assert.ok(date)
  const { scenario, best } = daily(date)
  assert.equal(scenario.condition.id, 'canyon-storm')
  assert.deepEqual(Object.keys(scenario.condition).sort(), ['cities', 'id', 'label', 'mult', 'note'])
  assert.ok(scenario.jobs.filter(j => ['Park City', 'Heber City'].includes(j.city)).length >= 2)
  assert.equal(best.result.totals.late, 0)
  assert.deepEqual(JSON.parse(JSON.stringify(scenario.condition)), scenario.condition)
  // a normal day has no condition
  let calm = null
  for (let i = 0; i < 40 && !calm; i++) { const d = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10); if (!dayCondition(d)) calm = d }
  assert.equal(daily(calm).scenario.condition, undefined)
})
test('storm legs: x1.6 (rounded) when a leg touches Park City or Heber City, nothing else changes, base table untouched', () => {
  const cond = { id: 'canyon-storm', label: 'Canyon storm', note: 'n', mult: 1.6, cities: ['Park City', 'Heber City'] }
  const calm = hand([{ city: 'Park City', size: 2 }, { city: 'Sandy', size: 2 }], 1)
  const storm = hand([{ city: 'Park City', size: 2 }, { city: 'Sandy', size: 2 }], 1, { condition: cond })
  assert.equal(legMinutes(storm, SHOP, 'Park City'), Math.round(44 * 1.6))
  assert.equal(legMinutes(storm, 'Park City', 'Sandy'), Math.round(driveMinutes('Park City', 'Sandy') * 1.6))
  assert.equal(legMinutes(storm, SHOP, 'Sandy'), driveMinutes(SHOP, 'Sandy'))
  assert.equal(legMinutes(storm, 'Park City', 'West Valley City'), Math.round(driveMinutes('Park City', 'West Valley City') * 1.6))
  assert.equal(driveMinutes(SHOP, 'Park City'), 44)
  const a = evaluate(calm, one('j1', 'j2')).teams[0], b = evaluate(storm, one('j1', 'j2')).teams[0]
  assert.equal(b.drive - a.drive, (Math.round(44 * 1.6) - 44) + (Math.round(driveMinutes('Park City', 'Sandy') * 1.6) - driveMinutes('Park City', 'Sandy')))
  assert.equal(b.stops[0].driveMin, Math.round(44 * 1.6))
  // the solver and insertion helpers use the same legs
  const ctx = compile(storm)
  assert.equal(evalRoute(ctx, [0, 1], null, true).drive, b.drive)
})

// ---------------------------------------------------------------- 2. curveball reference
function randomState(i) {
  const r = rng(900 + i)
  const { scenario, best } = practice(`b1cb${i}`)
  let plan = best.plan
  for (let k = 0; k < 4; k++) {
    const id = scenario.jobs[Math.floor(r() * scenario.jobs.length)].id
    const t = scenario.teams[Math.floor(r() * scenario.teams.length)].id
    const p = moveJob(plan, id, t, Math.floor(r() * 5))
    if (p && canLockIn(scenario, p)) plan = p
  }
  const cb = startCurveball(scenario, plan)
  const opts = { frozen: cb.frozen }
  let pl = cb.plan
  const slots = insertionDeltas(cb.scenario, pl, cb.job.id, opts)
  const s = slots[Math.floor(r() * slots.length)]
  pl = moveJob(pl, cb.job.id, s.teamId, s.index, opts)
  for (let k = 0; k < 4; k++) {
    const free = cb.scenario.jobs.filter(j => !cb.frozen.lockedJobIds.includes(j.id))
    const j = free[Math.floor(r() * free.length)]
    const t = cb.scenario.teams[Math.floor(r() * cb.scenario.teams.length)].id
    const p = moveJob(pl, j.id, t, cb.frozen.locked[t] + Math.floor(r() * 3), opts)
    if (p) pl = p
  }
  return { cb, player: pl }
}
test('curveball: the reference is a full re-plan from the frozen state and no player beats it, 100 random states', () => {
  const times = []
  let improved = 0
  for (let i = 0; i < 100; i++) {
    const { cb, player } = randomState(i)
    const t0 = performance.now()
    const sc = scoreCurveball(cb.scenario, cb.plan, player, cb.frozen)
    times.push(performance.now() - t0)
    assert.ok(sc.over >= 0, `state ${i}: over ${sc.over}`)
    assert.equal(sc.over, Math.round(sc.playerCost - sc.bestCost))
    assert.ok(sc.bestCost <= sc.playerCost + 1e-9)
    assert.ok(sc.bestCost <= sc.bestInsertion.cost + 1e-9, 'never worse than the best single placement')
    assert.equal(sc.kind, 'best-found')
    assert.equal(sc.skill, 'curveball')
    // the reference respects the locks and places every job
    assert.ok(sc.bestResult.canLockIn)
    for (const r of sc.bestPlan.routes) assert.deepEqual(r.jobIds.slice(0, (cb.frozen.lockedRoutes[r.teamId] || []).length), cb.frozen.lockedRoutes[r.teamId] || [])
    if (sc.replanSaves > 0) improved++
  }
  times.sort((a, b) => a - b)
  assert.ok(improved >= 10, `re-plan beat the best single placement in ${improved} of 100 states`)
  assert.ok(times[50] < 150, `p50 ${times[50]} ms`) // about 10 ms on a dev Mac; the bound is loose for slow CI
})

// ---------------------------------------------------------------- 3. solver multi-start
test('multi-start solver is within 0.5% (mean) of a long run on Daily-size days, and the Daily builds fast', () => {
  const gaps = [], builds = []
  for (const date of ['2027-02-02', '2027-02-05', '2027-02-08', '2027-02-10']) {
    const t0 = performance.now()
    const { scenario, best } = daily(date)
    builds.push(performance.now() - t0)
    const long = solveMulti(compile({ ...scenario, curveball: undefined }), { starts: 8, iters: 60, seed: 201 })
    gaps.push(Math.max(0, 100 * (best.cost - long.cost) / long.cost))
  }
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length
  assert.ok(mean <= 0.5, `mean gap ${mean.toFixed(2)}% (${gaps.map(g => g.toFixed(2)).join(', ')})`)
  assert.ok(Math.max(...builds) < 3500, `slowest build ${Math.max(...builds).toFixed(0)} ms`) // about 250 ms p50 / 700 ms max on a dev Mac
})
test('solveScenario can use several starts, and never does worse than one start', () => {
  const { scenario } = practice('multi1')
  const one1 = solveScenario(scenario, { mode: 'heuristic', iters: 10, seed: 3 })
  const six = solveScenario(scenario, { mode: 'heuristic', iters: 10, seed: 3, starts: 6 })
  assert.ok(six.cost <= one1.cost + 1e-9)
})

// ---------------------------------------------------------------- 4. coach
test('coach tips carry a skill tag and are given one at a time (each measured after the earlier ones)', () => {
  let n = 0
  const seen = new Set()
  for (let s = 1; s <= 10; s++) {
    const { scenario, best } = practice(`b1coach${s}`)
    const plan = { routes: scenario.teams.map((t, i) => ({ teamId: t.id, jobIds: scenario.jobs.filter((_, k) => k % scenario.teams.length === i).map(j => j.id) })) }
    const c = coach(scenario, plan, best)
    if (c.over <= 0) continue
    assert.equal(c.tips.length, c.lines.length)
    c.tips.forEach((t, i) => { assert.equal(t.text, c.lines[i]); assert.ok(t.skill === null || SKILLS.includes(t.skill), t.skill); if (t.skill) seen.add(t.skill) })
    let cur = plan
    c.items.forEach((it, k) => {
      assert.equal(it.step, k + 1)
      assert.ok(SKILLS.includes(it.skill))
      const before = evaluate(scenario, cur)
      const ids = cur.routes.map(r => [...r.jobIds])
      const J = scenario.jobs[it.j].id
      if (it.kind === 'swap') { const J2 = scenario.jobs[it.j2].id; ids[it.from][ids[it.from].indexOf(J)] = J2; ids[it.to][ids[it.to].indexOf(J2)] = J } else { ids[it.from] = ids[it.from].filter(x => x !== J); ids[it.to].splice(it.pos, 0, J) }
      cur = { routes: cur.routes.map((r, i) => ({ teamId: r.teamId, jobIds: ids[i] })) }
      assert.equal(Math.round(before.minutes - evaluate(scenario, cur).minutes), it.minutesSaved)
      n++
    })
    if (c.items.length) assert.equal(c.remaining, Math.max(0, Math.round(evaluate(scenario, cur).cost - best.cost)))
  }
  assert.ok(n >= 10, `fixes checked ${n}`)
  assert.ok(seen.size >= 2, [...seen].join())
})
test('coach never says anything the plan does not show: matched plans get no advice', () => {
  for (let n = 1; n <= 8; n++) {
    const { scenario, best } = lesson(n, 3)
    const c = coach(scenario, best.plan, best)
    assert.deepEqual(c.items, [])
    assert.match(c.lines[0], /matched/)
    assert.equal(c.tips[0].skill, null)
  }
})
test('lesson 5 coach: far jobs on different trucks are called out, with the far-city tag', () => {
  let called = 0
  for (let seed = 1; seed <= 12; seed++) {
    const { scenario, best } = lesson(5, seed)
    const far = scenario.jobs.filter(j => far2(scenario, j.id)).map(j => j.id)
    assert.ok(far.length >= 2)
    // put the two far jobs on different trucks, everything else as in the best plan
    const plan = { routes: best.plan.routes.map(r => ({ teamId: r.teamId, jobIds: r.jobIds.filter(id => id !== far[1]) })) }
    const other = plan.routes.find(r => !r.jobIds.includes(far[0]))
    other.jobIds.push(far[1])
    if (!canLockIn(scenario, plan)) continue
    const c = coach(scenario, plan, best)
    const t = c.tips.find(x => /different trucks/.test(x.text))
    if (t) { called++; assert.equal(t.skill, 'far-city') }
  }
  assert.ok(called >= 3, `far-city lines ${called}`)
})
function far2(scenario, id) { return legMinutes(scenario, SHOP, scenario.jobs.find(j => j.id === id).city) >= 44 }
test('curveball scoring is tagged curveball', () => {
  const { cb, player } = randomState(1)
  assert.equal(scoreCurveball(cb.scenario, cb.plan, player, cb.frozen).skill, 'curveball')
})

// ---------------------------------------------------------------- 6. lessons 5-8
test('lessons 1-8 exist in LESSON_TITLES; 5-8 carry pass targets of 8/6/5/4 percent over the best plan', () => {
  assert.deepEqual(LESSON_NUMBERS, [1, 2, 3, 4, 5, 6, 7, 8])
  for (const n of LESSON_NUMBERS) assert.ok(LESSON_TITLES[n].title && LESSON_TITLES[n].tip.length > 20)
  assert.deepEqual(LESSON_PASS, { 5: 8, 6: 6, 7: 5, 8: 4 })
  for (let n = 1; n <= 4; n++) assert.equal(LESSON_TITLES[n].pass, undefined) // old lessons unchanged
  assert.equal(lessonPassed(5, 8, 100), true)
  assert.equal(lessonPassed(5, 9, 100), false)
  assert.equal(lessonPassed(8, 4, 100), true)
  assert.equal(lessonPassed(8, 5, 100), false)
  assert.equal(lessonPassed(7, 0, 100), true)
  assert.equal(lessonPassed(2, 5, 100), null)
  assert.throws(() => lesson(9))
  assert.throws(() => lesson(0))
})
test('lessons 5-8: exact best plan, on time, deterministic, small, and shaped like the title says', () => {
  for (const n of [5, 6, 7, 8]) for (let seed = 1; seed <= 15; seed++) {
    const a = lesson(n, seed), b = lesson(n, seed)
    assert.deepEqual(a, b)
    const { scenario, best } = a
    assert.equal(best.kind, 'optimal')
    assert.equal(best.result.totals.late, 0)
    assert.equal(scenario.lesson.n, n)
    assert.equal(scenario.lesson.pass, LESSON_PASS[n])
    assert.equal(scenario.kind, 'lesson')
    assert.ok(scenario.jobs.length <= 8 && scenario.teams.length === 2)
    assert.ok(canLockIn(scenario, best.plan))
    if (n === 5) {
      const farJobs = scenario.jobs.filter(j => far2(scenario, j.id))
      assert.ok(farJobs.length >= 2)
      assert.ok(best.plan.routes.some(t => farJobs.every(j => t.jobIds.includes(j.id))), 'best plan sends one truck to the far jobs')
    }
    if (n === 6) {
      assert.ok(scenario.jobs.some(j => j.sizeLabel === 'TP' && j.size > 8))
      assert.ok(best.result.totals.dumps >= 2)
    }
    if (n === 7) {
      assert.ok(scenario.curveball && scenario.curveball.at >= 600 && scenario.curveball.job.id === 'cb1')
      const cb = startCurveball(scenario, best.plan)
      const slot = cheapestSlot(insertionDeltas(cb.scenario, cb.plan, 'cb1', { frozen: cb.frozen }))
      const placed = moveJob(cb.plan, 'cb1', slot.teamId, slot.index, { frozen: cb.frozen })
      assert.ok(scoreCurveball(cb.scenario, cb.plan, placed, cb.frozen).over >= 0)
    }
    if (n === 8) {
      assert.equal(scenario.condition.id, 'canyon-storm')
      const canyon = scenario.jobs.filter(j => scenario.condition.cities.includes(j.city))
      assert.ok(canyon.length >= 2)
      assert.ok(best.plan.routes.some(t => canyon.every(j => t.jobIds.includes(j.id))), 'best plan crosses the canyon with one truck')
    }
  }
})
test('lessons 1-4 are unchanged in shape (2 stars still unlock them; no pass field)', () => {
  for (let n = 1; n <= 4; n++) {
    const { scenario, best } = lesson(n, 2)
    assert.equal(best.kind, 'optimal')
    assert.equal(scenario.lesson.pass, undefined)
    assert.equal(scenario.curveball, undefined)
  }
})
