// Seeded scenario generators. Same input, same scenario, same best plan, on every device.
// Every generator returns { scenario, best: { plan, result, cost, kind } } and guarantees the best plan is on time.
import {
  CITIES, CITY_WEIGHT, SIZE_TABLE, DUMP_SITES, SHOP_CITY, NORTH_CITIES, SOUTH_CITIES, driveMinutes,
} from './data.js'
import { CONFIG, compile, evalRoute, idxToPlan, serviceMinutes, evaluate } from './engine.js'
import { solveScenario, solveHeuristic } from './solve.js'
import { freezePlan } from './curveball.js'
import { insertionDeltas } from './plan.js'
import { hashSeed, rng, pickWeighted, shuffle } from './rng.js'

export const SCENARIO_VERSION = 2

// 2-hour arrival windows used by day-sized scenarios: 8-10, 10-12, 12-2, 2-4.
export const DAY_WINDOWS = [[480, 600], [600, 720], [720, 840], [840, 960]]
export const LESSON_TITLES = {
  1: { title: 'Same side of town', tip: 'Everything is due by 11 am, so both trucks are needed: give each truck one side of the valley.' },
  2: { title: 'Order of stops', tip: 'With one truck, the order of stops changes the drive. Avoid zig-zagging back over ground you already covered.' },
  3: { title: 'Time windows', tip: 'Reach each job before its window closes. Arriving early only means waiting, so do the morning jobs first.' },
  4: { title: 'Truck space', tip: 'A truck holds 8/8. When the next job would overfill it, the truck dumps first, and a dump costs the drive plus 20 minutes. Everything must be reached by 2 pm.' },
}

const SIZE_BY_LABEL = Object.fromEntries(SIZE_TABLE.map(s => [s.label, s]))
const TEAM_COUNT_MAX = 9

function mkTeams(n) {
  return Array.from({ length: Math.min(n, TEAM_COUNT_MAX) }, (_, i) => ({ id: `T${i + 1}`, name: `Truck ${i + 1}` }))
}

function mkJob(id, city, sizeRow, type = 'residential', window = null) {
  const job = {
    id, city, size: sizeRow.eighths, sizeLabel: sizeRow.label, price: sizeRow.price, type,
    svc: serviceMinutes(sizeRow.eighths, type),
  }
  if (window) job.window = window
  return job
}

function randomJob(r, id, city, maxSize = Infinity) {
  const row = pickWeighted(r, SIZE_TABLE.filter(s => s.eighths <= maxSize), s => s.share)
  return mkJob(id, city, row, r() < 0.14 ? 'commercial' : 'residential')
}

const baseScenario = (kind, seed, teams, jobs, extra = {}) => ({
  v: SCENARIO_VERSION, kind, seed: String(seed), franchise: 'slc',
  shop: { city: SHOP_CITY }, startMin: CONFIG.START, shiftEnd: CONFIG.SHIFT_END, cap: CONFIG.CAP,
  teams, jobs, dumpSites: DUMP_SITES.map(s => ({ ...s })), ...extra,
})

// ---------------------------------------------------------------------------
// Full-size days (Daily and Practice)
// ---------------------------------------------------------------------------
const DAY_PRESETS = {
  // 5 trucks x 4-5 jobs: about 2-4 minutes of tapping on a phone, still real-sized teams.
  daily: { teams: 5, jobsMin: 20, jobsMax: 24, iters: 100, flex: 0.3 },
  // A smaller unscored day.
  practice: { teams: 4, jobsMin: 14, jobsMax: 18, iters: 60, flex: 0.3 },
}

/** Build a day. Used by daily(), practice() and the tests (override teams/jobs for small days). */
export function makeDay(seed, overrides = {}) {
  const kind = overrides.kind ?? 'daily'
  const P = { ...DAY_PRESETS[kind === 'practice' ? 'practice' : 'daily'], curveball: true, ...overrides }
  for (let attempt = 0; attempt < 12; attempt++) {
    const built = tryDay(seed, kind, P, attempt)
    if (built) return built
  }
  throw new Error(`Gauntlet: could not build a feasible day for seed ${seed}`)
}

function tryDay(seed, kind, P, attempt) {
  const r = rng(hashSeed(`${seed}|${kind}|${attempt}`))
  const cities = Object.keys(CITY_WEIGHT)
  const nJobs = P.jobsMin + Math.floor(r() * (P.jobsMax - P.jobsMin + 1))

  // two hot spots of the day pull some jobs together, so assignment is a real choice
  const hot = [pickWeighted(r, cities, c => CITY_WEIGHT[c]), pickWeighted(r, cities, c => CITY_WEIGHT[c])]
  const jobs = []
  for (let i = 0; i < nJobs; i++) {
    const h = r() < P.flex ? hot[Math.floor(r() * 2)] : null
    const city = h
      ? pickWeighted(r, cities, c => CITY_WEIGHT[c] / (1 + driveMinutes(h, c) / 8) ** 2)
      : pickWeighted(r, cities, c => CITY_WEIGHT[c])
    jobs.push(randomJob(r, `j${i + 1}`, city))
  }
  const teams = mkTeams(P.teams)
  const scenario = baseScenario(kind, seed, teams, jobs, {
    title: kind === 'daily' ? `Daily Day ${String(seed).replace(/^daily-/, '')}` : 'Practice day',
  })
  const ctx = compile(scenario)

  // 1. plan the day ignoring windows (anything before 4 pm is fine) and read off when each job is reached
  for (let j = 0; j < ctx.nJ; j++) { ctx.ja[j] = CONFIG.START; ctx.jb[j] = 960 }
  const open = solveHeuristic(ctx, { iters: 10, seed: 3 + attempt })
  const openTotals = open.routes.reduce((s, seq) => s + evalRoute(ctx, seq, null, true).late, 0)
  if (openTotals > 0) return null

  // 2. wrap each arrival in the 2-hour window that contains it (feasible by construction),
  //    then sometimes push a window later when that truck can still keep every promise
  const winIdx = new Array(ctx.nJ).fill(0)
  open.routes.forEach(seq => {
    const det = evalRoute(ctx, seq, null, true)
    det.stops.filter(s => s.kind === 'job').forEach((s, k) => {
      winIdx[seq[k]] = Math.max(0, Math.min(3, Math.floor((s.arrive - CONFIG.START) / 120)))
    })
  })
  const apply = j => {
    const w = DAY_WINDOWS[winIdx[j]]
    scenario.jobs[j].window = [w[0], w[1]]
    ctx.ja[j] = w[0]; ctx.jb[j] = w[1]
  }
  for (let j = 0; j < ctx.nJ; j++) apply(j)
  const order = shuffle(r, Array.from({ length: ctx.nJ }, (_, j) => j))
  for (const j of order) {
    if (winIdx[j] >= 3 || r() >= 0.3) continue
    const seq = open.routes.find(s => s.includes(j))
    winIdx[j]++; apply(j)
    if (evalRoute(ctx, seq, null, true).late > 0) { winIdx[j]--; apply(j) }
  }
  const constructed = idxToPlan(ctx, open.routes)

  // 3. best plan: search from the constructed plan; if it ever ends up late, keep the constructed one
  const solved = solveScenario(scenario, { init: constructed, iters: P.iters, seed: 11 })
  const base = evaluate(scenario, constructed)
  const best = solved.result.totals.late === 0 && solved.cost <= base.cost ? solved
    : { plan: constructed, result: base, cost: base.cost, kind: 'best-found', iters: 0 }
  if (best.result.totals.late > 0) return null

  // 4. the curveball
  if (P.curveball) {
    const cb = pickCurveball(scenario, best.plan, seed)
    if (!cb) return null
    scenario.curveball = cb
  }
  return { scenario, best: { plan: best.plan, result: best.result, cost: best.cost, kind: 'best-found' } }
}

/** A small add-on job at a fixed time (10:00 to 2:00, 30-minute steps) with at least a few on-time slots. */
function pickCurveball(scenario, bestPlan, seed) {
  for (let tryNo = 0; tryNo < 40; tryNo++) {
    const r = rng(hashSeed(`${seed}|curveball|${tryNo}`))
    const at = 600 + Math.floor(r() * 9) * 30
    const city = pickWeighted(r, Object.keys(CITY_WEIGHT), c => CITY_WEIGHT[c])
    const job = randomJob(r, 'cb1', city, 8 / 3)
    job.window = [at + 30, 1020]
    const sc2 = { ...scenario, jobs: [...scenario.jobs, job] }
    const frozen = freezePlan(scenario, bestPlan, at)
    const slots = insertionDeltas(sc2, bestPlan, job.id, { frozen })
    const onTime = slots.filter(s => s.onTime)
    if (onTime.length < 3) continue
    const cheapest = Math.min(...onTime.map(s => s.delta))
    if (cheapest < 8 || cheapest > 70) continue
    return { at, job }
  }
  return null
}

/** The Daily Day for a Mountain-time date string like "2026-12-16". */
export function daily(dateStr) {
  return makeDay(`daily-${dateStr}`, { kind: 'daily' })
}

/** An unscored random day. `seed` is any string or number (put it in the share link). */
export function practice(seed) {
  return makeDay(`practice-${seed}`, { kind: 'practice' })
}

// ---------------------------------------------------------------------------
// Lessons 1-4 (small, solved exactly)
// ---------------------------------------------------------------------------
const SMALL = ['Min', '1/8', '1/6'].map(l => SIZE_BY_LABEL[l])

function finishLesson(n, seed, scenario, accept) {
  const solved = solveScenario(scenario)
  if (accept && !accept(solved)) return null
  scenario.lesson = { n, ...LESSON_TITLES[n] }
  scenario.title = `Lesson ${n}: ${LESSON_TITLES[n].title}`
  return { scenario, best: { plan: solved.plan, result: solved.result, cost: solved.cost, kind: solved.kind } }
}

export function lesson(n, seed = 1) {
  if (!LESSONS[n]) throw new Error(`Gauntlet: no lesson ${n}`)
  for (let tryNo = 0; tryNo < 60; tryNo++) {
    const built = LESSONS[n](rng(hashSeed(`lesson${n}|${seed}|${tryNo}`)), `lesson${n}-${seed}`)
    if (built) return built
  }
  throw new Error(`Gauntlet: could not build lesson ${n} for seed ${seed}`)
}

const LESSONS = {
  // 2 trucks, 3 jobs north and 3 south of the shop
  1(r, seed) {
    const pick = (list, k) => Array.from({ length: k }, () => list[Math.floor(r() * list.length)])
    const cities = shuffle(r, [...pick(NORTH_CITIES, 3), ...pick(SOUTH_CITIES, 3)])
    const jobs = cities.map((c, i) => mkJob(`j${i + 1}`, c, SMALL[Math.floor(r() * 3)], 'residential', [480, 660]))
    const sc = baseScenario('lesson', seed, mkTeams(2), jobs)
    return finishLesson(1, seed, sc, s => s.result.totals.late === 0 && s.result.teams.every(t => {
      const sides = new Set(t.jobIds.map(id => NORTH_CITIES.includes(jobs.find(j => j.id === id).city) ? 'N' : 'S'))
      return sides.size <= 1
    }))
  },
  // 1 truck, 6 stops, the order matters
  2(r, seed) {
    const pool = CITIES.filter(c => c !== SHOP_CITY)
    const cities = shuffle(r, pool).slice(0, 6)
    const jobs = cities.map((c, i) => mkJob(`j${i + 1}`, c, SMALL[Math.floor(r() * 3)]))
    const sc = baseScenario('lesson', seed, mkTeams(1), jobs)
    const listed = { routes: [{ teamId: 'T1', jobIds: jobs.map(j => j.id) }] }
    return finishLesson(2, seed, sc, s => evaluate(sc, listed).cost >= s.cost + 15)
  },
  // 1 truck, 3 morning and 3 afternoon jobs, windows that change the answer
  3(r, seed) {
    const pool = CITIES.filter(c => c !== SHOP_CITY)
    const cities = shuffle(r, pool).slice(0, 6)
    const wins = shuffle(r, [[480, 720], [480, 720], [480, 720], [720, 960], [720, 960], [720, 960]])
    const jobs = cities.map((c, i) => mkJob(`j${i + 1}`, c, SMALL[Math.floor(r() * 3)], 'residential', wins[i]))
    const sc = baseScenario('lesson', seed, mkTeams(1), jobs)
    const open = baseScenario('lesson', seed, mkTeams(1), jobs.map(j => ({ ...j, window: null })))
    const free = solveScenario(open)
    return finishLesson(3, seed, sc, s => s.result.totals.late === 0 && s.cost >= free.cost + 8)
  },
  // 2 trucks, 7 jobs of different sizes, all due by 2 pm: together they cannot fit without a dump
  4(r, seed) {
    const rows = [1, 2, 3, 4, 5, 6].map(e => SIZE_TABLE.find(s => s.eighths === e))
    const pool = CITIES.filter(c => c !== SHOP_CITY)
    const cities = shuffle(r, pool).slice(0, 7)
    const sizes = cities.map(() => rows[Math.floor(r() * rows.length)])
    const total = sizes.reduce((s, x) => s + x.eighths, 0)
    if (total < 17 || total > 22) return null
    const jobs = cities.map((c, i) => mkJob(`j${i + 1}`, c, sizes[i], 'residential', [480, 840]))
    const sc = baseScenario('lesson', seed, mkTeams(2), jobs)
    return finishLesson(4, seed, sc, s => s.result.totals.late === 0 && s.result.totals.dumps >= 1)
  },
}

