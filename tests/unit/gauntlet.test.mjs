// Gauntlet engine: data, evaluation, generators, solvers, plan helpers, lock-in rules.
// Player names in tests are made up.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CITIES, CITY_COORDS, DRIVE_TIMES, DUMP_SITES, DUMP_CITY, driveMinutes, missingPairs, MATRIX, CITY_COUNT,
  evaluate, emptyPlan, moveJob, unassign, issues, canLockIn, insertionDeltas, cheapestSlot, findJob,
  daily, practice, lesson, makeDay, solveScenario, solveExact, DAY_WINDOWS, windowLabel, timeLabel,
} from '../../src/gauntlet/index.js'
import { evalRoute, compile, CONFIG } from '../../src/gauntlet/engine.js'
import { dayShape } from '../../src/gauntlet/generate.js'

const hand = (jobs, teams = 1, extra = {}) => ({
  v: 3, kind: 'test', seed: 'hand', shop: { city: 'Salt Lake City' }, startMin: 480, shiftEnd: 1080, cap: 8,
  teams: Array.from({ length: teams }, (_, i) => ({ id: `T${i + 1}`, name: `Truck ${i + 1}` })),
  jobs: jobs.map((j, i) => ({ id: `j${i + 1}`, type: 'residential', sizeLabel: '1/4', ...j, svc: j.svc ?? 30 })),
  dumpSites: DUMP_SITES.map(s => ({ ...s })),
  ...extra,
})
const plan1 = (...ids) => ({ routes: [{ teamId: 'T1', jobIds: ids }] })
const d = driveMinutes
const W = DUMP_CITY

// ---------------------------------------------------------------- data
test('drive table is complete, symmetric and covers 23 customer cities plus the West Valley City dump, all with coordinates', () => {
  assert.equal(CITIES.length, 23)
  assert.ok(!CITIES.includes(W))
  assert.equal(CITY_COUNT, 24)
  assert.deepEqual(missingPairs(), [])
  for (let a = 0; a < CITY_COUNT; a++) for (let b = 0; b < CITY_COUNT; b++) {
    assert.equal(MATRIX[a * CITY_COUNT + b], MATRIX[b * CITY_COUNT + a])
    if (a !== b) assert.ok(MATRIX[a * CITY_COUNT + b] >= 5)
  }
  for (const c of [...CITIES, W]) assert.ok(Array.isArray(CITY_COORDS[c]), c)
  assert.equal(DRIVE_TIMES.Provo.Lehi, 25)
})

// ---------------------------------------------------------------- evaluation by hand
test('single job: drive out and back, service, arrival time', () => {
  const sc = hand([{ city: 'Sandy', size: 2 }])
  const r = evaluate(sc, plan1('j1'))
  const dd = d('Salt Lake City', 'Sandy')
  // the truck drives home with the load (End of Day handles it)
  assert.equal(r.totals.drive, dd + dd)
  assert.equal(r.totals.dumps, 0)
  assert.equal(r.teams[0].stops[0].arrive, 480 + dd)
  assert.equal(r.teams[0].stops[0].depart, 480 + dd + 30)
  assert.equal(r.teams[0].stops.length, 1)
  assert.equal(r.teams[0].finish, 480 + dd + 30 + dd)
  assert.equal(r.minutes, dd + dd)
  assert.equal(r.cost, r.minutes)
  assert.ok(r.canLockIn)
})

test('early arrival waits, late arrival is counted and blocks lock-in', () => {
  const dd = d('Salt Lake City', 'Sandy')
  const early = evaluate(hand([{ city: 'Sandy', size: 2, window: [600, 720] }]), plan1('j1'))
  assert.equal(early.teams[0].stops[0].wait, 600 - (480 + dd))
  assert.equal(early.teams[0].stops[0].start, 600)
  assert.equal(early.totals.late, 0)
  const lateSc = hand([{ city: 'Sandy', size: 2, window: [480, 490] }])
  const late = evaluate(lateSc, plan1('j1'))
  assert.equal(late.totals.late, 480 + dd - 490)
  assert.equal(late.cost, late.minutes + CONFIG.LATE_WEIGHT * (480 + dd - 490))
  assert.equal(late.canLockIn, false)
  assert.match(issues(lateSc, plan1('j1')).find(i => i.type === 'late').text, /^Truck 1 is \d+ min late to Sandy: fix it first\.$/)
})

test('a load that would pass 8/8 gets the cheapest dump inserted automatically', () => {
  const sc = hand([{ city: 'Draper', size: 5 }, { city: 'Murray', size: 5 }])
  const r = evaluate(sc, plan1('j1', 'j2'))
  const T = r.teams[0]
  assert.deepEqual(T.stops.map(s => s.kind), ['job', 'dump', 'job'])
  assert.deepEqual(T.stops.filter(s => s.kind === 'dump').map(s => s.city), [W])
  const drive = d('Salt Lake City', 'Draper') + d('Draper', W) + d(W, 'Murray') + d('Murray', 'Salt Lake City')
  assert.equal(T.drive, drive)
  assert.equal(T.dumpMin, 20)
  assert.equal(T.minutes, drive + 20)
  assert.equal(T.stops[0].load, 5)
  assert.equal(T.stops[2].load, 5)
  // two jobs that fit one load: no dump at all
  const small = evaluate(hand([{ city: 'Draper', size: 3 }, { city: 'Murray', size: 5 }]), plan1('j1', 'j2'))
  assert.equal(small.totals.dumps, 0)
})

test('overtime counts double and does not block lock-in', () => {
  const sc = hand([{ city: 'Provo', size: 2, svc: 560 }])
  const r = evaluate(sc, plan1('j1'))
  const finish = 480 + 49 + 560 + d('Provo', 'Salt Lake City')
  assert.equal(r.teams[0].overtime, finish - 1080)
  assert.equal(r.minutes, 49 + d('Provo', 'Salt Lake City') + 2 * (finish - 1080))
  assert.ok(r.canLockIn)
  assert.equal(r.issues.find(i => i.type === 'overtime').blocking, false)
})

test('unused trucks cost nothing; empty plan cannot be locked in', () => {
  const sc = hand([{ city: 'Sandy', size: 2 }], 2)
  const r = evaluate(sc, emptyPlan(sc))
  assert.equal(r.cost, 0)
  assert.equal(r.canLockIn, false)
  assert.equal(r.issues[0].type, 'unassigned')
  assert.match(r.issues[0].text, /Sandy.*needs a truck/)
})

// ---------------------------------------------------------------- generators
test('same seed gives the identical day; different seed differs', () => {
  const a = daily('2026-12-16'), b = daily('2026-12-16'), c = daily('2026-12-17')
  assert.deepEqual(a, b)
  assert.notDeepEqual(a.scenario.jobs, c.scenario.jobs)
  assert.deepEqual(practice(7), practice(7))
  assert.deepEqual(lesson(2, 5), lesson(2, 5))
  assert.notDeepEqual(lesson(2, 5).scenario.jobs, lesson(2, 6).scenario.jobs)
})

test('Daily Day is calibrated: trucks and jobs follow the weekday, real size mix, 2-hour windows, a curveball', () => {
  let jobs = 0, commercial = 0, small = 0, dumps = 0, n = 0, perTruck = 0, trucks = 0
  for (let i = 1; i <= 21; i++) { // three of each weekday
    const date = `2027-03-${String(i).padStart(2, '0')}`
    const { scenario, best } = daily(date)
    const shape = dayShape(date)
    assert.equal(scenario.teams.length, shape.teams)
    assert.ok(scenario.jobs.length >= shape.jobsMin && scenario.jobs.length <= shape.jobsMax, `${date}: ${scenario.jobs.length} jobs`)
    for (const j of scenario.jobs) {
      assert.ok(DAY_WINDOWS.some(w => w[0] === j.window[0] && w[1] === j.window[1]))
      assert.ok(CITIES.includes(j.city))
      assert.ok(j.size > 0 && j.size <= 20) // TP and bigger: 9.5 to 20 eighths (one to three loads)
      assert.equal(j.svc, Math.round(15 + 8 * j.size + (j.type === 'commercial' ? 10 : 0)))
    }
    const cb = scenario.curveball
    assert.ok(cb.at >= 600 && cb.at <= 840 && cb.at % 30 === 0)
    assert.ok(cb.job.size <= 8 / 3 + 1e-9)
    assert.equal(best.kind, 'best-found')
    jobs += scenario.jobs.length; n++
    perTruck += scenario.jobs.length; trucks += scenario.teams.length
    commercial += scenario.jobs.filter(j => j.type === 'commercial').length
    small += scenario.jobs.filter(j => j.size <= 2).length
    dumps += best.result.totals.dumps
  }
  const comm = commercial / jobs, smallShare = small / jobs, meanDumps = dumps / n
  assert.ok(perTruck / trucks > 3.6 && perTruck / trucks < 5.3, `jobs per truck ${perTruck / trucks}`)
  assert.ok(comm > 0.07 && comm < 0.24, `commercial ${comm}`)
  assert.ok(smallShare > 0.4 && smallShare < 0.75, `small share ${smallShare}`) // real: <Min..1/4 is about 57%
  assert.ok(meanDumps > 4 && meanDumps < 24, `dumps per day ${meanDumps}`) // TP jobs dump mid-job, big loads add dumps
})

test('the best plan is on time and complete on 50+ seeds (daily, practice, lessons)', () => {
  const check = ({ scenario, best }, label) => {
    const r = evaluate(scenario, best.plan)
    assert.equal(r.totals.late, 0, `${label} late`)
    assert.equal(r.unassigned.length, 0, `${label} unassigned`)
    assert.ok(r.canLockIn, label)
    assert.equal(r.cost, best.cost, label)
  }
  for (let i = 1; i <= 8; i++) check(daily(`2027-04-${String(i).padStart(2, '0')}`), `daily ${i}`)
  for (let i = 1; i <= 40; i++) check(practice(i), `practice ${i}`)
  for (let l = 1; l <= 4; l++) for (let s = 1; s <= 6; s++) {
    const g = lesson(l, s)
    check(g, `lesson ${l}/${s}`)
    assert.equal(g.best.kind, 'optimal')
  }
})

test('lessons have the shape the plan asks for', () => {
  const l1 = lesson(1, 3).scenario
  assert.equal(l1.teams.length, 2); assert.equal(l1.jobs.length, 6)
  const l2 = lesson(2, 3).scenario
  assert.equal(l2.teams.length, 1); assert.equal(l2.jobs.length, 6)
  const l3 = lesson(3, 3).scenario
  assert.ok(l3.jobs.every(j => (j.window[0] === 480 && j.window[1] === 720) || (j.window[0] === 720 && j.window[1] === 960)))
  const l4 = lesson(4, 3)
  assert.ok(l4.best.result.totals.dumps >= 1)
  assert.ok(l4.scenario.jobs.every(j => j.price === null || j.price > 0))
  for (let n = 1; n <= 4; n++) assert.ok(lesson(n).scenario.lesson.tip.length > 20)
  assert.throws(() => lesson(9))
})

// ---------------------------------------------------------------- exact solver vs brute force
function bruteForce(scenario) {
  const ids = scenario.jobs.map(j => j.id), T = scenario.teams.length
  let best = Infinity
  const perms = a => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p])))
  const cache = new Map()
  const routeCost = (t, list) => {
    const key = list.join(',')
    if (!cache.has(key)) cache.set(key, evaluate(scenario, { routes: [{ teamId: 'T1', jobIds: list }] }).cost)
    return cache.get(key)
  }
  const teamBest = new Map()
  const bestFor = list => {
    const key = [...list].sort().join(',')
    if (!teamBest.has(key)) teamBest.set(key, list.length ? Math.min(...perms(list).map(p => routeCost(0, p))) : 0)
    return teamBest.get(key)
  }
  for (let a = 0; a < T ** ids.length; a++) {
    const groups = Array.from({ length: T }, () => [])
    let x = a
    ids.forEach(id => { groups[x % T].push(id); x = Math.floor(x / T) })
    best = Math.min(best, groups.reduce((s, g) => s + bestFor(g), 0))
  }
  return best
}

test('exact solver equals brute force through the public evaluate()', () => {
  for (let s = 1; s <= 6; s++) {
    for (const t of [1, 2, 3]) {
      const { scenario } = makeDay(`bf-${s}-${t}`, { kind: 'practice', teams: t, jobsMin: 5, jobsMax: 5, curveball: false })
      assert.equal(solveExact(scenario).cost, bruteForce(scenario), `${s}/${t}`)
    }
  }
  for (let l = 1; l <= 4; l++) {
    const { scenario, best } = lesson(l, 2)
    assert.equal(best.cost, bruteForce(scenario), `lesson ${l}`)
  }
})

test('heuristic matches exact on small days, and stays within a few percent', () => {
  let optimal = 0, n = 0, worst = 0
  for (let s = 1; s <= 12; s++) {
    const { scenario } = makeDay(`small-${s}`, { kind: 'practice', teams: 3, jobsMin: 7, jobsMax: 7, curveball: false })
    const ex = solveExact(scenario).cost
    const h = solveScenario(scenario, { mode: 'heuristic', iters: 25, seed: 1 })
    assert.ok(h.cost >= ex - 1e-6)
    const gap = (h.cost - ex) / ex
    worst = Math.max(worst, gap)
    if (gap < 1e-9) optimal++
    n++
  }
  assert.ok(optimal >= 9, `optimal ${optimal}/${n}`)
  assert.ok(worst < 0.08, `worst gap ${worst}`)
})

test('heuristic with the daily budget is within a few percent of a long run', () => {
  let sum = 0, worst = 0, n = 0
  for (let s = 1; s <= 6; s++) {
    const { scenario, best } = daily(`2027-05-0${s}`)
    const long = solveScenario(scenario, { mode: 'heuristic', iters: 250, seed: 99 })
    const quick = solveScenario(scenario, { mode: 'heuristic', iters: 25, seed: 1 })
    assert.ok(best.cost <= quick.cost + 1e-6 || best.result.totals.late === 0)
    const gap = (quick.cost - Math.min(long.cost, best.cost)) / Math.min(long.cost, best.cost)
    sum += gap; worst = Math.max(worst, gap); n++
  }
  assert.ok(sum / n < 0.04, `mean gap ${sum / n}`)
  assert.ok(worst < 0.10, `worst gap ${worst}`)
})

// ---------------------------------------------------------------- plan helpers
test('insertionDeltas matches evaluate for every slot', () => {
  for (let s = 1; s <= 5; s++) {
    const { scenario, best } = practice(100 + s)
    for (const job of scenario.jobs.slice(0, 6)) {
      const without = unassign(best.plan, job.id)
      const base = evaluate(scenario, without)
      const slots = insertionDeltas(scenario, best.plan, job.id)
      assert.equal(slots.length, scenario.teams.length + without.routes.reduce((a, r) => a + r.jobIds.length, 0))
      for (const slot of slots) {
        const moved = moveJob(best.plan, job.id, slot.teamId, slot.index)
        const e = evaluate(scenario, moved)
        assert.equal(slot.delta, e.minutes - base.minutes)
        assert.equal(slot.driveDelta, e.totals.drive - base.totals.drive)
        assert.equal(slot.dumpsDelta, e.totals.dumps - base.totals.dumps)
        const team = e.teams.find(t => t.teamId === slot.teamId)
        assert.equal(slot.late, team.late)
        assert.equal(slot.onTime, team.late === 0)
        assert.deepEqual(findJob(moved, job.id), { teamId: slot.teamId, index: slot.index })
      }
    }
  }
})

test('moveJob and unassign return new plans and never mutate', () => {
  const sc = hand([{ city: 'Sandy', size: 1 }, { city: 'Draper', size: 1 }, { city: 'Murray', size: 1 }], 2)
  const p = { routes: [{ teamId: 'T1', jobIds: ['j1', 'j2'] }, { teamId: 'T2', jobIds: ['j3'] }] }
  const snap = JSON.stringify(p)
  const m = moveJob(p, 'j1', 'T2', 0)
  assert.deepEqual(m.routes, [{ teamId: 'T1', jobIds: ['j2'] }, { teamId: 'T2', jobIds: ['j1', 'j3'] }])
  assert.deepEqual(moveJob(p, 'j1', 'T1', 1).routes[0].jobIds, ['j2', 'j1'])
  assert.deepEqual(moveJob(p, 'j1', 'T1', 99).routes[0].jobIds, ['j2', 'j1'])
  assert.deepEqual(unassign(p, 'j3').routes[1].jobIds, [])
  assert.equal(moveJob(p, 'j1', 'T9', 0), null)
  assert.equal(JSON.stringify(p), snap)
  assert.deepEqual(findJob(p, 'j3'), { teamId: 'T2', index: 0 })
  assert.equal(findJob(unassign(p, 'j3'), 'j3'), null)
  assert.ok(sc)
})

test('lock-in rules: needs every job on a truck and nobody late', () => {
  const { scenario, best } = practice(21)
  assert.ok(canLockIn(scenario, best.plan))
  const missing = unassign(best.plan, scenario.jobs[0].id)
  assert.equal(canLockIn(scenario, missing), false)
  assert.equal(issues(scenario, missing).filter(i => i.type === 'unassigned').length, 1)
  // everything on one truck in id order is late somewhere
  const pile = { routes: scenario.teams.map((t, i) => ({ teamId: t.id, jobIds: i === 0 ? scenario.jobs.map(j => j.id) : [] })) }
  const r = evaluate(scenario, pile)
  assert.equal(r.canLockIn, r.totals.late === 0)
  assert.ok(r.totals.late > 0)
  assert.ok(r.issues.some(i => i.type === 'late' && /^Truck 1 is \d+ min late to [A-Za-z ]+: fix it first\.$/.test(i.text)))
  // duplicate and unknown ids block too
  const dup = { routes: [{ teamId: 'T1', jobIds: [...best.plan.routes[0].jobIds, best.plan.routes[0].jobIds[0]] }, ...best.plan.routes.slice(1)] }
  assert.equal(canLockIn(scenario, dup), false)
  assert.equal(canLockIn(scenario, { routes: [{ teamId: 'T1', jobIds: ['nope'] }] }), false)
})

test('cheapestSlot prefers on-time slots', () => {
  const slots = [
    { teamId: 'T1', index: 0, delta: 5, lateAdded: 20, late: 20, onTime: false },
    { teamId: 'T2', index: 0, delta: 40, lateAdded: 0, late: 0, onTime: true },
  ]
  assert.equal(cheapestSlot(slots).teamId, 'T2')
})

test('route evaluation is consistent between fast and detailed paths', () => {
  const { scenario, best } = practice(33)
  const ctx = compile(scenario)
  for (const r of best.plan.routes) {
    const seq = r.jobIds.map(id => ctx.jid.get(id))
    assert.equal(evalRoute(ctx, seq), evalRoute(ctx, seq, null, true).cost)
  }
})

test('formatting helpers', () => {
  assert.equal(timeLabel(480), '8 am')
  assert.equal(timeLabel(570), '9:30 am')
  assert.equal(timeLabel(720), '12 pm')
  assert.equal(windowLabel([480, 600]), '8–10 am')
  assert.equal(windowLabel([600, 720]), '10 am–12 pm')
  assert.equal(windowLabel([720, 840]), '12–2 pm')
  assert.equal(windowLabel(null), 'Anytime')
})
