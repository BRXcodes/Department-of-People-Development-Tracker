// Logic round: dumps in West Valley City, end-of-day and TP dumps, time-aware dump placement, paid waiting,
// generated windows and shape, curveball clock, best-plan strength, scoring and weekly board fairness.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  evaluate, daily, practice, lesson, solveScenario, moveJob, insertionDeltas, cheapestSlot, startCurveball, freezePlan,
  scoreDaily, weeklyScore, WEEK_PAD, driveMinutes, DUMP_SITES, DUMP_CITY, DUMP_ESTIMATED, CITIES, DRIVE_TIMES, SIZE_TABLE,
  DAY_WINDOWS, DAY_WINDOW_MIX, jobWindowLabel, missingPairs,
} from '../../src/gauntlet/index.js'
import { compile, evalRoute, evalWithFlags, CONFIG } from '../../src/gauntlet/engine.js'
import { CITY_WEIGHT } from '../../src/gauntlet/data.js'
import { solveHeuristic } from '../../src/gauntlet/solve.js'
import { buildBoard } from '../../src/gauntlet/hubLogic.js'
const SHOP = 'Salt Lake City', W = DUMP_CITY, d = driveMinutes
const hand = (jobs, teams = 1, extra = {}) => ({
  v: 3, kind: 'test', seed: 'hand', shop: { city: SHOP }, startMin: 480, shiftEnd: 1080, cap: 8,
  teams: Array.from({ length: teams }, (_, i) => ({ id: `T${i + 1}`, name: `Truck ${i + 1}` })),
  jobs: jobs.map((j, i) => ({ id: `j${i + 1}`, type: 'residential', sizeLabel: '1/4', svc: 30, ...j })),
  dumpSites: DUMP_SITES.map(s => ({ ...s })), ...extra,
})
const one = (...ids) => ({ routes: [{ teamId: 'T1', jobIds: ids }] })
// ---------------------------------------------------------------- 2. one dump location: West Valley City
test('2. every dump is in West Valley City, labelled as such, 20 minutes, with estimated drive times', () => {
  assert.equal(DUMP_SITES.length, 1)
  assert.equal(DUMP_SITES[0].city, W)
  assert.equal(DUMP_SITES[0].name, 'Dump (West Valley City)')
  assert.equal(DUMP_ESTIMATED, true)
  assert.equal(CONFIG.DUMP_SERVICE, 20)
  assert.equal(CITY_WEIGHT[W], undefined)
  assert.ok(!CITIES.includes(W))
  assert.deepEqual(missingPairs(), [])
  for (const c of CITIES) { assert.ok(d(c, W) >= 15 && d(c, W) <= 70, c); assert.equal(d(c, W), d(W, c)) }
  assert.ok(d(W, 'Tooele') <= d(SHOP, 'Tooele')) // West Valley City is nearer Tooele than Salt Lake City is
  for (let i = 1; i <= 6; i++) for (const { scenario, best } of [daily(`2027-06-0${i}`), practice(`w${i}`)]) {
    assert.deepEqual(scenario.dumpSites.map(s => s.city), [W])
    assert.ok(scenario.jobs.every(j => j.city !== W))
    assert.ok(scenario.curveball.job.city !== W)
    for (const t of best.result.teams) for (const s of t.stops) if (s.kind === 'dump') { assert.equal(s.city, W); assert.equal(s.name, 'Dump (West Valley City)') }
  }
  for (let n = 1; n <= 4; n++) for (let s = 1; s <= 10; s++) assert.ok(lesson(n, s).scenario.jobs.every(j => j.city !== W))
})
test('2. the owner\'s GPS table is untouched', () => {
  const gps = [['Provo', 'Lehi', 25], ['Provo', 'Orem', 14], ['Salt Lake City', 'Sandy', 22], ['Eagle Mountain', 'Salt Lake City', 67],
    ['Tooele', 'West Jordan', 50], ['Pleasant Grove', 'Park City', 70], ['Murray', 'West Jordan', 18]]
  for (const [a, b, v] of gps) assert.equal(d(a, b), v, `${a}-${b}`)
  assert.equal(DRIVE_TIMES.Provo.Lehi, 25)
  assert.equal(CITIES.length * (CITIES.length - 1) / 2, 253)
})
// ---------------------------------------------------------------- 3. end of day
test('3. a truck can drive home loaded: no dump after the last job (End of Day and consolidation handle it)', () => {
  const sc = hand([{ city: 'Draper', size: 8, svc: 79 }])
  const r = evaluate(sc, one('j1'))
  assert.equal(r.totals.dumps, 0)
  assert.deepEqual(r.teams[0].stops.map(s => s.kind), ['job'])
  assert.equal(r.teams[0].finish, 480 + d(SHOP, 'Draper') + 79 + d('Draper', SHOP))
  assert.equal(r.minutes, d(SHOP, 'Draper') + d('Draper', SHOP))
  const two = evaluate(hand([{ city: 'Draper', size: 8 }, { city: 'Sandy', size: 8 }]), one('j1', 'j2'))
  assert.equal(two.totals.dumps, 1) // Full + Full: one dump between, none at the end
  assert.equal(evaluate(hand([{ city: 'Sandy', size: 2 }], 2), { routes: [{ teamId: 'T1', jobIds: [] }, { teamId: 'T2', jobIds: ['j1'] }] }).teams[0].dumps, 0)
})
test('3. no best plan wastes a dump trip at the end of the day', () => {
  for (let i = 1; i <= 8; i++) {
    const { best } = practice(`eod${i}`)
    for (const t of best.result.teams) assert.ok(!t.stops.some(s => s.final), `${t.teamId} dumps on the way home`)
  }
})
// ---------------------------------------------------------------- 4. time-aware dumps
function allFlagSets(ctx, seq) {
  const n = seq.length, out = []
  for (let m = 0; m < 1 << n; m++) {
    const f = Array.from({ length: n }, (_, i) => !!((m >> i) & 1))
    let load = 0, ok = true
    for (let i = 0; i < n && ok; i++) {
      if (ctx.jo[seq[i]] > 0) { if (load > 0) ok = false; load = ctx.jr[seq[i]] } else load += ctx.js[seq[i]]
      if (load > ctx.cap + 1e-6) ok = false
      if (f[i]) load = 0
    }
    if (ok) out.push(f)
  }
  return out
}
test('4. dump placement: a dump choice never makes an otherwise on-time route late', () => {
  // found by search: dumping after job 1 (the cheapest detour) makes Sandy late; dumping after job 2 is on time
  const sc = hand([
    { city: SHOP, size: 4, svc: 35, window: [600, 720] },
    { city: 'Heber City', size: 3, svc: 35, window: [720, 840] },
    { city: 'Sandy', size: 2, svc: 35, window: [720, 840] },
  ])
  const ctx = compile(sc), seq = [0, 1, 2]
  const sets = allFlagSets(ctx, seq)
  assert.ok(sets.some(f => evalWithFlags(ctx, seq, f, null, true).late > 0), 'some dump placement is late')
  assert.ok(sets.some(f => evalWithFlags(ctx, seq, f, null, true).late === 0), 'some dump placement is on time')
  assert.equal(evaluate(sc, one('j1', 'j2', 'j3')).totals.late, 0)
})
test('4. dump placement is optimal (cost and lateness) against every feasible set of dumps, 600 random routes', () => {
  let seed = 12345
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
  const cities = Object.keys(CITY_WEIGHT)
  let timeAware = 0
  for (let t = 0; t < 600; t++) {
    const n = 3 + Math.floor(rnd() * 4)
    const jobs = Array.from({ length: n }, () => {
      const a = 480 + 120 * Math.floor(rnd() * 3)
      return { city: cities[Math.floor(rnd() * cities.length)], size: 1 + Math.floor(rnd() * 5) + (rnd() < 0.1 ? 4 : 0), svc: 35, window: [a, a + 120] }
    })
    const sc = hand(jobs), ctx = compile(sc), seq = jobs.map((_, i) => i)
    const sets = allFlagSets(ctx, seq)
    let best = Infinity, blind = null, blindV = Infinity
    for (const f of sets) {
      const e = evalWithFlags(ctx, seq, f, null, true)
      best = Math.min(best, e.cost)
      if (e.drive + e.dumpMin < blindV) { blindV = e.drive + e.dumpMin; blind = e }
    }
    const got = evalRoute(ctx, seq, null, true)
    assert.equal(got.cost, best, `route ${t}`)
    if (blind.late > 0 && got.late === 0) timeAware++
  }
  assert.ok(timeAware >= 1, `time-aware beats a time-blind choice ${timeAware} times`)
})
// ---------------------------------------------------------------- 5. TP jobs
test('5. a TP job fills the truck, makes a mid-job dump trip, then finishes with the rest on board', () => {
  const tp = SIZE_TABLE.find(s => s.label === 'TP')
  assert.ok(tp.eighths > 8 && tp.eighths < 12)
  assert.ok(Math.abs(tp.share - 0.12) < 1e-9)
  const svc = Math.round(15 + 8 * tp.eighths)
  const sc = hand([{ city: 'Draper', size: tp.eighths, sizeLabel: 'TP', svc }])
  const r = evaluate(sc, one('j1'))
  const T = r.teams[0]
  assert.deepEqual(T.stops.map(s => s.kind + (s.midJob ? ':mid' : s.final ? ':final' : '')), ['job', 'dump:mid'])
  assert.equal(T.stops[0].load, tp.eighths - 8) // load after = TP size - 8
  assert.equal(T.stops[1].jobId, 'j1')
  assert.equal(T.dumps, 1)
  const dd = d('Draper', W)
  assert.equal(T.finish, 480 + d(SHOP, 'Draper') + svc + 2 * dd + 20 + d('Draper', SHOP))
  const full = evaluate(hand([{ city: 'Draper', size: 8, svc: 79 }]), one('j1'))
  assert.ok(T.minutes > full.teams[0].minutes + 2 * dd) // a TP costs a whole extra dump trip over a Full
  // the leftover rides with the next job: TP then a small job needs no extra dump before the end
  const next = evaluate(hand([{ city: 'Draper', size: tp.eighths, sizeLabel: 'TP', svc }, { city: 'Sandy', size: 2 }]), one('j1', 'j2'))
  assert.equal(next.totals.dumps, 1)
  // a TP needs an empty truck: after another job the truck must dump first
  const after = evaluate(hand([{ city: 'Sandy', size: 2 }, { city: 'Draper', size: tp.eighths, sizeLabel: 'TP', svc }]), one('j1', 'j2'))
  assert.equal(after.totals.dumps, 2)
})
test('5. TP is about 12% of generated jobs and days stay realistic', () => {
  let tps = 0, jobs = 0, finishLate = 0, trucks = 0
  for (let i = 1; i <= 16; i++) {
    const { scenario, best } = daily(`2027-07-${String(i).padStart(2, '0')}`)
    jobs += scenario.jobs.length; tps += scenario.jobs.filter(j => j.sizeLabel === 'TP').length
    for (const t of best.result.teams) { trucks++; if (t.finish > 19 * 60) finishLate++ }
  }
  const share = tps / jobs
  assert.ok(share > 0.07 && share < 0.17, `TP share ${share}`)
  assert.ok(finishLate / trucks < 0.1, `trucks home after 7 pm: ${finishLate}/${trucks}`)
})
// ---------------------------------------------------------------- 6. waiting counts, day shape
test('6. wait is paid time: it is in minutes, in cost, and in every total', () => {
  const dd = d(SHOP, 'Sandy')
  const sc = hand([{ city: 'Sandy', size: 2, window: [600, 720] }])
  const r = evaluate(sc, one('j1'))
  const wait = 600 - (480 + dd)
  assert.equal(r.totals.wait, wait)
  assert.equal(r.minutes, dd + d('Sandy', SHOP) + wait)
  assert.equal(r.cost, r.minutes)
  assert.equal(r.minutes, r.totals.minutes)
  assert.equal(r.minutes, r.teams.reduce((s, t) => s + t.minutes, 0))
  assert.equal(r.teams[0].minutes, r.teams[0].drive + r.teams[0].dumpMin + r.teams[0].wait + 2 * r.teams[0].overtime)
  assert.equal(CONFIG.WAIT_WEIGHT, 1)
})
test('6. generated best plans: no idle truck, at most 9 jobs per truck, on time', () => {
  const days = []
  for (let i = 1; i <= 14; i++) days.push(daily(`2027-08-${String(i).padStart(2, '0')}`))
  for (let i = 1; i <= 20; i++) days.push(practice(`shape${i}`))
  for (const { scenario, best } of days) {
    assert.equal(best.result.totals.late, 0)
    for (const t of best.result.teams) assert.ok(t.jobCount >= 1 && t.jobCount <= 9, `${scenario.seed}: ${t.name} has ${t.jobCount} jobs`)
  }
})
// ---------------------------------------------------------------- 7. windows independent of the plan
test('7. day windows come from the booking mix (8-10 most common), not from a plan', () => {
  assert.ok(Math.abs(DAY_WINDOW_MIX.reduce((a, b) => a + b, 0) - 1) < 1e-9)
  assert.equal(DAY_WINDOW_MIX.indexOf(Math.max(...DAY_WINDOW_MIX)), 0)
  const count = [0, 0, 0, 0]
  let n = 0
  for (let i = 1; i <= 18; i++) {
    const { scenario } = daily(`2027-09-${String(i).padStart(2, '0')}`)
    for (const j of scenario.jobs) { count[DAY_WINDOWS.findIndex(w => w[0] === j.window[0] && w[1] === j.window[1])]++; n++ }
  }
  assert.ok(count.every(c => c > 0))
  assert.ok(count[0] > count[1] && count[0] > count[2] && count[0] > count[3], count.join(','))
  count.forEach((c, k) => assert.ok(Math.abs(c / n - DAY_WINDOW_MIX[k]) < 0.13, // dispatch caps each window (WINDOW_ROOM), so the early share is a little below the raw mix
     `window ${k}: ${c / n}`))
  // windows keep their promise through regeneration: some plan is on time, and a window-blind plan is not cheaper by much
  const { scenario, best } = daily('2027-09-03')
  assert.equal(best.result.totals.late, 0)
  const blind = { ...scenario, jobs: scenario.jobs.map(j => ({ ...j, window: [480, 960] })) }
  assert.ok(solveScenario(blind, { mode: 'heuristic', iters: 40, seed: 5 }).cost <= best.cost + 1e-9)
})
// ---------------------------------------------------------------- 8. curveball clock
test('8. a truck already home restarts from the shop at the curveball time: the inserted stop arrives after it', () => {
  const sc = hand([{ city: 'Sandy', size: 2 }, { city: 'Orem', size: 2 }], 2)
  const plan = { routes: [{ teamId: 'T1', jobIds: ['j1'] }, { teamId: 'T2', jobIds: ['j2'] }] }
  const cbJob = { id: 'cb1', city: 'Murray', size: 1, sizeLabel: '1/8', type: 'residential', svc: 23, window: [780, 1020], curveball: true }
  const sc2 = { ...sc, curveball: { at: 780, job: cbJob }, jobs: [...sc.jobs, cbJob] }
  const frozen = freezePlan(sc2, plan, 780)
  assert.deepEqual(frozen.locked, { T1: 1, T2: 1 })
  assert.equal(frozen.atShop.T1, true) // Sandy is 9:00 am work: back at the shop long before 1 pm
  const base = evaluate(sc2, plan, { frozen })
  const slot = insertionDeltas(sc2, plan, 'cb1', { frozen }).find(s => s.teamId === 'T1')
  const moved = moveJob(plan, 'cb1', 'T1', slot.index, { frozen })
  const after = evaluate(sc2, moved, { frozen })
  const stop = after.teams[0].stops.find(s => s.jobId === 'cb1')
  assert.equal(stop.arrive, 780 + d(SHOP, 'Murray'))
  assert.equal(stop.wait, 0)
  const trip = d(SHOP, 'Murray') + d('Murray', SHOP)
  assert.equal(slot.delta, trip)
  assert.equal(after.minutes - base.minutes, trip)
  // an empty truck starts at the curveball time too
  const sc3 = hand([{ city: 'Sandy', size: 2 }], 2)
  const sc4 = { ...sc3, jobs: [...sc3.jobs, { ...cbJob, id: 'cb1' }] }
  const f2 = freezePlan(sc4, { routes: [{ teamId: 'T1', jobIds: ['j1'] }, { teamId: 'T2', jobIds: [] }] }, 780)
  const e2 = evaluate(sc4, { routes: [{ teamId: 'T1', jobIds: ['j1'] }, { teamId: 'T2', jobIds: ['cb1'] }] }, { frozen: f2 })
  assert.equal(e2.teams[1].stops[0].arrive, 780 + d(SHOP, 'Murray'))
})
test('8. no stop inserted after the lock arrives before the curveball time (36 generated days, every slot)', () => {
  let slotsSeen = 0, past = 0
  for (let s = 1; s <= 36; s++) {
    const { scenario, best } = s % 3 ? practice(`cbt${s}`) : daily(`2027-10-${String((s / 3) | 0 || 1).padStart(2, '0')}`)
    const cb = startCurveball(scenario, best.plan)
    for (const slot of insertionDeltas(cb.scenario, cb.plan, 'cb1', { frozen: cb.frozen })) {
      const moved = moveJob(cb.plan, 'cb1', slot.teamId, slot.index, { frozen: cb.frozen })
      const t = evaluate(cb.scenario, moved, { frozen: cb.frozen }).teams.find(x => x.teamId === slot.teamId)
      const L = cb.frozen.locked[slot.teamId]
      const jobStops = t.stops.filter(x => x.kind === 'job')
      for (const st of jobStops.slice(L)) { slotsSeen++; if (st.arrive < cb.at) past++ }
    }
  }
  assert.ok(slotsSeen > 300)
  assert.equal(past, 0)
})
test('8. the curveball job is an any-time-today add-on that must be done by 5 pm, and says so', () => {
  for (let i = 1; i <= 8; i++) {
    const { scenario } = daily(`2027-11-0${i}`)
    const { at, job } = scenario.curveball
    assert.deepEqual(job.window, [at, 1020])
    assert.equal(jobWindowLabel({ ...job, curveball: true }), 'by 5 pm')
  }
  assert.equal(jobWindowLabel({ id: 'j1', window: [480, 600] }), '8–10 am')
})
// ---------------------------------------------------------------- 9. best plan strength and build time
test('9. the shipped best plan is within 3% of a long run on most days, and the Daily builds fast', () => {
  const dates = Array.from({ length: 10 }, (_, i) => `2027-12-${String(i + 1).padStart(2, '0')}`)
  const times = []
  let within = 0, sum = 0
  for (const date of dates) {
    const t0 = performance.now()
    const { scenario, best } = daily(date)
    times.push(performance.now() - t0)
    const ctx = compile(JSON.parse(JSON.stringify(scenario)))
    let long = Infinity
    for (const seed of [91, 92]) long = Math.min(long, solveHeuristic(ctx, { iters: 150, seed }).cost)
    const gap = (best.cost - Math.min(long, best.cost)) / Math.min(long, best.cost)
    sum += gap; if (gap <= 0.03) within++
  }
  assert.ok(within >= 7, `${within}/10 days within 3% of a long run`)
  assert.ok(sum / dates.length < 0.03, `mean gap ${sum / dates.length}`)
  times.sort((a, b) => a - b)
  assert.ok(times[5] < 900, `median Daily build ${times[5]} ms`) // about 160 ms on the dev Mac; generous for slow CI
})
// ---------------------------------------------------------------- 10. curveball can add, never refund
test('10. scoreDaily: the curveball never subtracts from planning mistakes', () => {
  for (let p = -20; p <= 120; p += 7) for (let c = -40; c <= 60; c += 5) {
    const s = scoreDaily(p, c, 900)
    assert.ok(s.totalOver >= p)
    assert.ok(s.curveOver >= 0)
    assert.equal(s.curveOver - s.curveBonus, c)
    assert.equal(s.totalOver, p + s.curveOver)
  }
  const s = scoreDaily(103, -109, 700)
  assert.equal(s.totalOver, 103); assert.equal(s.curveBonus, 109)
  assert.equal(scoreDaily(-7, 0, 500).headline, 'Beat our best day by 7 min!')
  assert.equal(scoreDaily(12, 3, 500).headline, '+15 min over the best day')
  assert.equal(scoreDaily(0, 0, 500).headline, 'Matched the best day!')
})
// ---------------------------------------------------------------- 11. weekly board
test('11. weekly score: mean of the best 3 percents, no penalty for missing days, so playing more never hurts', () => {
  assert.equal(WEEK_PAD, 0) // compatibility export: missing days are free now
  assert.deepEqual(weeklyScore([4]), { score: 4, days: 1, qualified: false, counted: 1 })
  assert.deepEqual(weeklyScore([0, 10]), { score: 5, days: 2, qualified: true, counted: 2 })
  let seed = 7
  const rnd = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 4294967296 }
  for (let t = 0; t < 300; t++) {
    const pcts = Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => Math.round(rnd() * 250) / 10)
    const x = Math.round(rnd() * 250) / 10
    // an extra Daily can only lower (or keep) the score: the best 3 can only get better
    if (pcts.length >= 2) assert.ok(weeklyScore([...pcts, x]).score <= weeklyScore(pcts).score + 1e-9, `${pcts} + ${x}`)
  }
})
test('11. the weekly board: steady play beats one lucky day; one Daily is not qualified; no rank numbers', () => {
  const rows = [
    { player: 'Cy', day: '2026-12-16', pct_over: 0 },
    ...[10, 12, 30, 20].map((t, i) => ({ player: 'Bob', day: `2026-12-1${6 + i}`, pct_over: t })),
    { player: 'émile', day: '2026-12-16', pct_over: 5 }, { player: 'Zed', day: '2026-12-16', pct_over: 5 }, { player: 'adam', day: '2026-12-16', pct_over: 5 },
  ]
  const b = buildBoard(rows, 'Cy')
  assert.equal(b.rows[0].player, 'Bob')     // qualified: (10 + 12 + 20) / 3 = 14
  assert.ok(b.rows.slice(1).every(r => !r.qualified))
  assert.deepEqual(b.rows.slice(1).map(r => r.player), ['adam', 'Cy', 'émile', 'Zed'] .sort((x, y) => (x.toLowerCase() < y.toLowerCase() ? -1 : 1)))
  assert.ok(b.me && !('rank' in b.me))
})
// ---------------------------------------------------------------- 17. data notes
test('17. suspect GPS entries are tracked (report to the owner, do not edit)', () => {
  const suspect = {
    'Eagle Mountain-Salt Lake City': 67, 'Eagle Mountain-Murray': 57, 'Eagle Mountain-West Jordan': 56, 'Eagle Mountain-Sandy': 50,
    'Eagle Mountain-Layton': 97, 'Eagle Mountain-Payson': 69, 'Eagle Mountain-Springville': 64,
    'Tooele-West Jordan': 50, 'Tooele-Murray': 52, 'Pleasant Grove-Park City': 70,
  }
  for (const [k, v] of Object.entries(suspect)) {
    const i = [...CITIES].sort((x, y) => y.length - x.length).map(c => k.indexOf(c + '-') === 0 ? c : null).find(Boolean)
    const a = i, b = k.slice(i.length + 1)
    assert.equal(d(a, b), v, `${k}: this GPS value changed; if the owner re-checked it, update this list`)
  }
  // direct legs only (no shortest-path closure): the table's worst triangle violation is documented, not hidden
  let worst = 0
  for (const a of CITIES) for (const b of CITIES) for (const c of CITIES) if (a !== b && b !== c && a !== c) worst = Math.max(worst, d(a, b) - (d(a, c) + d(c, b)))
  assert.ok(worst > 0 && worst <= 12, `largest triangle violation ${worst}`)
  assert.equal(d('Eagle Mountain', 'Layton'), 97) // 85 via Saratoga Springs, but the player sees 97
})
