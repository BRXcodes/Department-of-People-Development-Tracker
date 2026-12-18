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

export const SCENARIO_VERSION = 3

// 2-hour arrival windows used by day-sized scenarios: 8-10, 10-12, 12-2, 2-4.
export const DAY_WINDOWS = [[480, 600], [600, 720], [720, 840], [840, 960]]
// How customers pick a window (ASSUMPTION: 8-10 is the most common; owner to confirm with real bookings).
// Windows are drawn independently of any plan; a day is kept only if some plan can keep every promise, and that
// filter drops days that are heavy in early windows, so the kept days show about 39/28/19/14.
export const DAY_WINDOW_MIX = [0.42, 0.27, 0.19, 0.12]
export const LESSON_TITLES = {
  1: { title: 'Same side of town', tip: 'Everything is due by 11 am, so both trucks are needed: give each truck one side of the valley.' },
  2: { title: 'Order of stops', tip: 'With one truck, the order of stops changes the drive. Avoid zig-zagging back over ground you already covered.' },
  3: { title: 'Time windows', tip: 'Reach each job before its window closes. Arriving before a window opens means waiting, and waiting counts as minutes, so do the morning jobs first.' },
  4: { title: 'Truck space', tip: 'A truck holds 8/8. When a load would go over, the truck must dump. Every dump costs the drive to West Valley City plus 20 minutes, and each truck also dumps its last load on the way home, so fewer dump trips is better. Everything must be reached by 2 pm.' },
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
  // `starts` scratch solves (different seeds) are run and the cheapest on-time plan is kept as the best plan.
  daily: { teams: 5, jobsMin: 20, jobsMax: 24, iters: 30, starts: 3, flex: 0.3 },
  // A smaller unscored day.
  practice: { teams: 4, jobsMin: 14, jobsMax: 18, iters: 14, starts: 3, flex: 0.3 },
}
/** A truck with no jobs or more than this many is not a believable day: such days are regenerated. */
export const MAX_JOBS_PER_TRUCK = 9
/** Build a day. Used by daily(), practice() and the tests (override teams/jobs for small days). */
export function makeDay(seed, overrides = {}) {
  const kind = overrides.kind ?? 'daily'
  const P = { ...DAY_PRESETS[kind === 'practice' ? 'practice' : 'daily'], curveball: true, ...overrides }
  for (let attempt = 0; attempt < 30; attempt++) {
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
      ? pickWeighted(r, cities, c => { const q = 1 + driveMinutes(h, c) / 8; return CITY_WEIGHT[c] / (q * q) })
      : pickWeighted(r, cities, c => CITY_WEIGHT[c])
    const job = randomJob(r, `j${i + 1}`, city)
    // the customer's window comes from the booking mix, not from any plan
    const w = DAY_WINDOWS[pickWeighted(r, [0, 1, 2, 3], k => DAY_WINDOW_MIX[k])]
    job.window = [w[0], w[1]]
    jobs.push(job)
  }
  const scenario = baseScenario(kind, seed, mkTeams(P.teams), jobs, {
    title: kind === 'daily' ? `Daily Day ${String(seed).replace(/^daily-/, '')}` : 'Practice day',
  })
  const ctx = compile(scenario)
  const badShape = routes => routes.some(seq => seq.length === 0 || seq.length > MAX_JOBS_PER_TRUCK)
  const lateOf = routes => routes.reduce((s, seq) => s + evalRoute(ctx, seq, null, true).late, 0)
  // 1. quick feasibility check: if a fast solve cannot keep every window, regenerate the day (no fitting windows to a plan)
  const quick = solveHeuristic(ctx, { iters: 0, seed: 3 + attempt })
  if (lateOf(quick.routes) > 0) return null
  // an idle or overloaded truck in the quick plan stays so in the full solve (22 of 22 in a 120-day check): regenerate early
  if (badShape(quick.routes)) return null
  // 2. best plan: the cheapest of several scratch-start solves
  let bestR = null
  for (let k = 0; k < P.starts; k++) {
    const res = solveHeuristic(ctx, { iters: P.iters, seed: 11 + k, diversify: k > 0 })
    if (!bestR || res.cost < bestR.cost - 1e-9) bestR = res
    // an idle or overloaded truck in the first full solve: throw the day away now (saves build time)
    if (k === 0 && badShape(res.routes)) return null
  }
  if (lateOf(bestR.routes) > 0) return null
  if (badShape(bestR.routes)) return null
  const plan = idxToPlan(ctx, bestR.routes)
  const result = evaluate(scenario, plan)
  const best = { plan, result, cost: result.cost, kind: 'best-found' }
  // 3. the curveball
  if (P.curveball) {
    const cb = pickCurveball(scenario, best.plan, seed)
    if (!cb) return null
    scenario.curveball = cb
  }
  return { scenario, best }
}
/**
 * A small add-on job at a fixed time (10:00 to 2:00, 30-minute steps) with at least a few on-time slots.
 * It is an "any time today" job: it must be done by 5 pm (window [at, 5 pm], shown as "by 5 pm").
 */
function pickCurveball(scenario, bestPlan, seed) {
  for (let tryNo = 0; tryNo < 40; tryNo++) {
    const r = rng(hashSeed(`${seed}|curveball|${tryNo}`))
    const at = 600 + Math.floor(r() * 9) * 30
    const city = pickWeighted(r, Object.keys(CITY_WEIGHT), c => CITY_WEIGHT[c])
    const job = randomJob(r, 'cb1', city, 8 / 3)
    job.window = [at, 1020]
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
    // three different north cities and three different south cities, so every job can be named by its city
    const cities = shuffle(r, [...NORTH_CITIES, ...shuffle(r, SOUTH_CITIES).slice(0, 3)])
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
  // 2 trucks, 7 jobs of different sizes, all due by 2 pm: together they cannot fit without an extra dump
  4(r, seed) {
    const rows = [1, 2, 3, 4, 5, 6].map(e => SIZE_TABLE.find(s => s.eighths === e))
    const pool = CITIES.filter(c => c !== SHOP_CITY)
    const cities = shuffle(r, pool).slice(0, 7)
    const sizes = cities.map(() => rows[Math.floor(r() * rows.length)])
    const total = sizes.reduce((s, x) => s + x.eighths, 0)
    if (total < 17 || total > 22) return null
    const jobs = cities.map((c, i) => mkJob(`j${i + 1}`, c, sizes[i], 'residential', [480, 840]))
    const sc = baseScenario('lesson', seed, mkTeams(2), jobs)
    // every used truck dumps once on the way home; the lesson needs at least one extra, forced dump in the best plan
    return finishLesson(4, seed, sc, s => s.result.totals.late === 0 && s.result.totals.dumps > s.result.teams.filter(t => t.jobCount > 0).length)
  },
}

