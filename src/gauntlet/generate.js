// Seeded scenario generators. Same input, same scenario, same best plan, on every device.
// Every generator returns { scenario, best: { plan, result, cost, kind } } and guarantees the best plan is on time.
import {
  CITIES, CITY_WEIGHT, SIZE_TABLE, DUMP_SITES, SHOP_CITY, NORTH_CITIES, SOUTH_CITIES, driveMinutes,
  WEEKDAY_SHAPE, COMMERCIAL_SHARE, PRICE_MIX, TP_PRICES, tpEighths, CANYON_CITIES, FAR_MINUTES,
} from './data.js'
import { CONFIG, compile, evalRoute, idxToPlan, serviceMinutes, evaluate, legMinutes } from './engine.js'
import { solveScenario, solveHeuristic, solveMulti } from './solve.js'
import { freezePlan } from './curveball.js'
import { insertionDeltas } from './plan.js'
import { hashSeed, rng, pickWeighted, shuffle } from './rng.js'

export const SCENARIO_VERSION = 4

// 2-hour arrival windows used by day-sized scenarios: 8-10, 10-12, 12-2, 2-4.
export const DAY_WINDOWS = [[480, 600], [600, 720], [720, 840], [840, 960]]
// How customers pick a window (ASSUMPTION: 8-10 is the most common; owner to confirm with real bookings).
// Windows are drawn independently of any plan; a day is kept only if some plan can keep every promise, and that
// filter drops days that are heavy in early windows, so the kept days show about 39/28/19/14.
export const DAY_WINDOW_MIX = [0.42, 0.27, 0.19, 0.12]
// Most jobs per truck that dispatch books into each window (8-10, 10-12, 12-2, 2-4) before it is full.
export const WINDOW_ROOM = [1.4, 1.6, 1.9, 2.2]
// `pass` (lessons 5-8) is the most the player may be over the best plan, in percent, to pass the lesson. `skill` is the coach tag.
export const LESSON_TITLES = {
  1: { title: 'Same side of town', tip: 'Everything is due by 11 am, so both trucks are needed: give each truck one side of the valley.' },
  2: { title: 'Order of stops', tip: 'With one truck, the order of stops changes the drive. Avoid zig-zagging back over ground you already covered.' },
  3: { title: 'Time windows', tip: 'Reach each job before its window closes. Arriving before a window opens means waiting, and waiting counts as minutes, so do the morning jobs first.' },
  4: { title: 'Truck space', tip: 'A truck holds 8/8. When a load would go over, the truck must dump. Every dump costs the drive to West Valley City plus 20 minutes, so fewer dump trips is better. A truck can come back to the shop with a load still on it. Everything must be reached by 2 pm.' },
  5: { title: 'Far-city day trip', skill: 'far-city', pass: 8, tip: 'Two jobs are far from the shop and close to each other. A far drive out and back is long, so send one truck to both and keep the other truck in town. Pass: within 8% of the best plan.' },
  6: { title: 'Truck+ loads', skill: 'truck-load', pass: 6, tip: 'A job bigger than one truck (TP, $824 and up) fills the truck, drives to the dump, comes back and finishes the rest. It needs an empty truck, so do not fill the truck before it. A job over two loads needs two dump trips. Pass: within 6% of the best plan.' },
  7: { title: 'Curveball re-plan', skill: 'curveball', pass: 5, tip: 'Part-way through the day a new job arrives. Stops already driven are locked. Re-plan everything else, on every truck, to fit it in with the least extra driving. Pass: within 5% of the best plan.' },
  8: { title: 'Storm day', skill: 'far-city', pass: 4, tip: 'Snow in the canyons: every drive to or from Park City or Heber City takes 60% longer today. Keep the canyon jobs together on one truck, so you cross the canyon once. Pass: within 4% of the best plan.' },
}
/** Lesson numbers in order. */
export const LESSON_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8]
/** Pass targets (max percent over the best plan) for lessons 5-8. Lessons 1-4 pass on stars as before. */
export const LESSON_PASS = Object.freeze(Object.fromEntries(Object.entries(LESSON_TITLES).filter(([, v]) => v.pass).map(([n, v]) => [Number(n), v.pass])))
/** True when `over` minutes on a best plan of `bestCost` passes lesson n (5-8). Lessons without a target return null. */
export function lessonPassed(n, over, bestCost) {
  const pass = LESSON_PASS[n]
  if (pass == null) return null
  return over <= 0 || (bestCost > 0 && 100 * over / bestCost <= pass + 1e-9)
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

/**
 * A job drawn from the real mix: customer type first (14% commercial), then a size from that type's price mix. TP jobs take a
 * real TP price, so about a third of them are bigger than one truck (9.5 to 20 eighths: two or three loads).
 */
function randomJob(r, id, city, maxSize = Infinity) {
  const type = r() < COMMERCIAL_SHARE ? 'commercial' : 'residential'
  const mix = PRICE_MIX[type]
  const row = pickWeighted(r, SIZE_TABLE.filter(s => s.eighths <= maxSize), s => mix[s.label] ?? s.share)
  if (row.label === 'TP') {
    const price = TP_PRICES[type][Math.floor(r() * TP_PRICES[type].length)]
    const job = mkJob(id, city, { label: 'TP', eighths: tpEighths(price), price }, type)
    job.loads = Math.ceil(job.size / CONFIG.CAP - 1e-9) // truck loads the job needs (2 or 3): one mid-job dump trip per extra load
    return job
  }
  return mkJob(id, city, row, type)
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
  // The Daily takes its trucks and job count from the weekday (WEEKDAY_SHAPE); jobsMin/jobsMax here are the fallback.
  // `starts` scratch solves (different seeds) are run and the cheapest on-time plan is kept as the best plan.
  daily: { teams: 5, jobsMin: 20, jobsMax: 24, iters: 20, starts: 6, flex: 0.3 },
  // A smaller unscored day.
  practice: { teams: 4, jobsMin: 14, jobsMax: 18, iters: 14, starts: 3, flex: 0.3 },
}
/** A truck with no jobs or more than this many is not a believable day: such days are regenerated. */
export const MAX_JOBS_PER_TRUCK = 9
/** How many times a day may re-book late jobs into a later window before it is thrown away. */
const REBOOK_ROUNDS = 4
/** About 1 Daily in 8 is a canyon storm. */
export const STORM_RATE = 0.125
/** The canyon storm day condition: legs that touch Park City or Heber City take 1.6 times as long. */
export const CANYON_STORM = Object.freeze({
  id: 'canyon-storm', label: 'Canyon storm', mult: 1.6, cities: CANYON_CITIES,
  note: 'Snow in the canyons: every drive to or from Park City or Heber City takes 60% longer today.',
})
/** 0 (Sunday) to 6 for a 'YYYY-MM-DD' Mountain date, or null. */
export function weekdayOf(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr))
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).getUTCDay() : null
}
/** Trucks and job range for a Daily date, from the real weekday shape. */
export function dayShape(dateStr) {
  const w = weekdayOf(dateStr)
  if (w === null) return null
  const { teams, perTeam } = WEEKDAY_SHAPE[w]
  const n = Math.round(teams * perTeam)
  return { weekday: w, teams, jobsMin: n - 1, jobsMax: n + 1 }
}
/** The seeded day condition for a Daily date: the canyon storm on about 1 day in 8, else null. */
export function dayCondition(dateStr) {
  return rng(hashSeed(`daily-${dateStr}|condition`))() < STORM_RATE ? { ...CANYON_STORM, cities: [...CANYON_STORM.cities] } : null
}
/** Build a day. Used by daily(), practice() and the tests (override teams/jobs/condition for small days). */
export function makeDay(seed, overrides = {}) {
  const kind = overrides.kind ?? 'daily'
  const date = kind === 'daily' ? /^daily-(\d{4}-\d{2}-\d{2})$/.exec(String(seed))?.[1] : null
  const shape = date ? dayShape(date) : null
  const P = { ...DAY_PRESETS[kind === 'practice' ? 'practice' : 'daily'], ...(shape || {}), curveball: true, ...overrides }
  if (P.condition === undefined) P.condition = date ? dayCondition(date) : null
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
  // on a storm day the canyon cities get busier, so the storm matters to the plan
  const cw = c => CITY_WEIGHT[c] * (P.condition && P.condition.cities?.includes(c) ? 3 : 1)
  // two hot spots of the day pull some jobs together, so assignment is a real choice
  const hot = [pickWeighted(r, cities, cw), pickWeighted(r, cities, cw)]
  const jobs = [], used = [0, 0, 0, 0]
  for (let i = 0; i < nJobs; i++) {
    const h = r() < P.flex ? hot[Math.floor(r() * 2)] : null
    const city = h
      ? pickWeighted(r, cities, c => { const q = 1 + driveMinutes(h, c) / 8; return cw(c) / (q * q) })
      : pickWeighted(r, cities, cw)
    const job = randomJob(r, `j${i + 1}`, city)
    // the customer's window comes from the booking mix, not from any plan. Dispatch only offers a window while it has room
    // (WINDOW_ROOM jobs per truck), and loads of more than one truck are booked for the morning (before 12 pm, or before 2 pm
    // for one-and-a-bit loads), because they take most of the day.
    const open = [0, 1, 2, 3].filter(k => used[k] < Math.ceil(P.teams * WINDOW_ROOM[k]) && (job.size <= CONFIG.CAP || k < (job.size > 12 ? 2 : 3)))
    const k = pickWeighted(r, open.length ? open : [0, 1, 2, 3], q => DAY_WINDOW_MIX[q])
    used[k]++
    job.window = [DAY_WINDOWS[k][0], DAY_WINDOWS[k][1]]
    jobs.push(job)
  }
  if (P.condition && jobs.filter(j => P.condition.cities.includes(j.city)).length < 2) return null
  const extra = { title: kind === 'daily' ? `Daily Day ${String(seed).replace(/^daily-/, '')}` : 'Practice day' }
  if (P.condition) extra.condition = { id: P.condition.id, label: P.condition.label, note: P.condition.note, mult: P.condition.mult, cities: [...P.condition.cities] }
  const mk = () => baseScenario(kind, seed, mkTeams(P.teams), jobs, extra)
  let scenario = mk(), ctx = compile(scenario)
  const badShape = routes => routes.some(seq => seq.length === 0 || seq.length > MAX_JOBS_PER_TRUCK)
  const lateOf = routes => routes.reduce((s, seq) => s + evalRoute(ctx, seq, null, true).late, 0)
  // 1. quick feasibility check. A job that a fast plan reaches late is re-booked into the next window (dispatch would offer the
  // customer a later slot), a few rounds at most; a day that is still late after that is regenerated.
  let quick
  for (let round = 0; ; round++) {
    quick = solveHeuristic(ctx, { iters: 0, seed: 3 + attempt })
    const lateJobs = new Set()
    quick.routes.forEach(seq => { for (const s of evalRoute(ctx, seq, null, true).stops) if (s.kind === 'job' && s.late > 0) lateJobs.add(s.jobId) })
    if (!lateJobs.size) break
    if (round >= REBOOK_ROUNDS) return null
    let moved = 0
    for (const j of jobs) {
      const k = lateJobs.has(j.id) ? DAY_WINDOWS.findIndex(w => w[0] === j.window[0]) : -1
      if (k >= 0 && k < 3) { j.window = [DAY_WINDOWS[k + 1][0], DAY_WINDOWS[k + 1][1]]; moved++ }
    }
    if (!moved) return null
    scenario = mk(); ctx = compile(scenario)
  }
  // an idle or overloaded truck in the quick plan stays so in the full solve (22 of 22 in a 120-day check): regenerate early
  if (badShape(quick.routes)) return null
  // 2. best plan: the cheapest of several scratch-start solves
  const bestR = solveMulti(ctx, { starts: P.starts, iters: P.iters, seed: 11, firstCheck: res => !badShape(res.routes) })
  if (!bestR) return null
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
    // trucks can go home loaded, so the lesson needs at least one forced dump (a load over 8/8) in the best plan
    return finishLesson(4, seed, sc, s => s.result.totals.late === 0 && s.result.totals.dumps >= 1)
  },
  // 2 trucks, 7 jobs: two far jobs next to each other and five in town. One truck should take both far jobs.
  5(r, seed) {
    const pair = pickFrom(r, FAR_PAIRS)
    const near = shuffle(r, CITIES.filter(c => c !== SHOP_CITY && legMinutes0(c) < FAR_MINUTES)).slice(0, 5)
    const cities = shuffle(r, [...pair, ...near])
    const jobs = cities.map((c, i) => mkJob(`j${i + 1}`, c, SMALL[Math.floor(r() * 3)], 'residential', [480, 960]))
    const sc = baseScenario('lesson', seed, mkTeams(2), jobs)
    const far = jobs.filter(j => pair.includes(j.city)).map(j => j.id)
    return finishLesson(5, seed, sc, s => s.result.totals.late === 0 && sameTruck(s.plan, far) && splitCost(sc, s, far[1]) >= 18)
  },
  // 2 trucks, 6 jobs: one job bigger than a truck (TP) and five others. Do the big load on an empty truck.
  6(r, seed) {
    const tpPrice = pickFrom(r, [824, 900, 1000, 1250, 1499, 1600])
    const tp = { label: 'TP', eighths: tpEighths(tpPrice), price: tpPrice }
    const rows = [1, 2, 3, 4, 5].map(e => SIZE_TABLE.find(s => s.eighths === e))
    const cities = shuffle(r, CITIES.filter(c => c !== SHOP_CITY)).slice(0, 6)
    const jobs = cities.map((c, i) => mkJob(`j${i + 1}`, c, i === 0 ? tp : rows[Math.floor(r() * rows.length)], 'residential', [480, 960]))
    const sc = baseScenario('lesson', seed, mkTeams(2), shuffleJobs(r, jobs))
    const listed = { routes: [0, 1].map(t => ({ teamId: `T${t + 1}`, jobIds: sc.jobs.filter((_, i) => i % 2 === t).map(j => j.id) })) }
    return finishLesson(6, seed, sc, s => s.result.totals.late === 0 && s.result.totals.dumps >= 2 && evaluate(sc, listed).cost >= s.cost + 15)
  },
  // 2 trucks, 6 jobs, then a new job arrives at a fixed time (stops already driven are locked)
  7(r, seed) {
    const cities = shuffle(r, CITIES.filter(c => c !== SHOP_CITY)).slice(0, 6)
    const jobs = cities.map((c, i) => mkJob(`j${i + 1}`, c, SMALL[Math.floor(r() * 3)], 'residential', [480, 900]))
    const sc = baseScenario('lesson', seed, mkTeams(2), jobs)
    const built = finishLesson(7, seed, sc, s => s.result.totals.late === 0)
    if (!built) return null
    const cb = pickCurveball(sc, built.best.plan, seed)
    if (!cb) return null
    sc.curveball = cb
    // the choice of truck must matter: the cheapest and the dearest on-time slot differ by at least 20 min
    const sc2 = { ...sc, jobs: [...sc.jobs, { ...cb.job, curveball: true }] }
    const slots = insertionDeltas(sc2, built.best.plan, cb.job.id, { frozen: freezePlan(sc, built.best.plan, cb.at) }).filter(x => x.onTime)
    if (Math.max(...slots.map(x => x.delta)) - Math.min(...slots.map(x => x.delta)) < 20) return null
    return built
  },
  // 2 trucks, 7 jobs on a canyon storm day: 2-3 canyon jobs and the rest in the valley. Cross the canyon with one truck.
  8(r, seed) {
    const canyon = shuffle(r, CANYON_CITIES.flatMap(c => [c, c])).slice(0, 2 + Math.floor(r() * 2))
    const valley = shuffle(r, CITIES.filter(c => c !== SHOP_CITY && !CANYON_CITIES.includes(c) && legMinutes0(c) < FAR_MINUTES)).slice(0, 7 - canyon.length)
    const cities = shuffle(r, [...canyon, ...valley])
    const jobs = cities.map((c, i) => mkJob(`j${i + 1}`, c, SMALL[Math.floor(r() * 3)], 'residential', [480, 1020]))
    const sc = baseScenario('lesson', seed, mkTeams(2), jobs, { condition: { id: CANYON_STORM.id, label: CANYON_STORM.label, note: CANYON_STORM.note, mult: CANYON_STORM.mult, cities: [...CANYON_STORM.cities] } })
    const ids = jobs.filter(j => CANYON_CITIES.includes(j.city)).map(j => j.id)
    return finishLesson(8, seed, sc, s => s.result.totals.late === 0 && sameTruck(s.plan, ids) && splitCost(sc, s, ids[1]) >= 25)
  },
}
// ---- helpers for lessons 5-8
const FAR_PAIRS = [['Park City', 'Heber City'], ['Provo', 'Springville'], ['Orem', 'Provo'], ['Payson', 'Springville'], ['Heber City', 'Provo']]
const legMinutes0 = c => legMinutes({ condition: null }, SHOP_CITY, c)
const pickFrom = (r, arr) => arr[Math.floor(r() * arr.length)]
const shuffleJobs = (r, jobs) => shuffle(r, jobs).map((j, i) => ({ ...j, id: `j${i + 1}` }))
const sameTruck = (plan, ids) => plan.routes.some(t => ids.every(id => t.jobIds.includes(id)))
/** Extra minutes if `jobId` goes to the other truck instead (its best slot there), keeping everything else as it is. */
function splitCost(sc, solved, jobId) {
  const from = solved.plan.routes.find(t => t.jobIds.includes(jobId))
  const other = solved.plan.routes.find(t => t !== from)
  const without = { routes: solved.plan.routes.map(t => ({ teamId: t.teamId, jobIds: t.jobIds.filter(id => id !== jobId) })) }
  let bestCost = Infinity
  for (let p = 0; p <= other.jobIds.length; p++) {
    const route = without.routes.find(t => t.teamId === other.teamId)
    const cand = { routes: without.routes.map(t => t === route ? { teamId: t.teamId, jobIds: [...t.jobIds.slice(0, p), jobId, ...t.jobIds.slice(p)] } : t) }
    bestCost = Math.min(bestCost, evaluate(sc, cand).cost)
  }
  return bestCost - solved.cost
}
