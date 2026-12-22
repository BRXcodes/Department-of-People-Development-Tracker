// Gauntlet engine core: compile a scenario, evaluate a route (with automatic dumps), evaluate a whole plan.
// Pure logic. All times are minutes since midnight. All teams start and end at the shop.
import { MATRIX, CITY_COUNT, cityIndex, SHOP_CITY } from './data.js'

export const CONFIG = Object.freeze({
  CAP: 8,               // truck holds 8/8
  START: 480,           // 8:00 am
  SHIFT_END: 1080,      // 6:00 pm
  DUMP_SERVICE: 20,     // minutes spent at a dump site
  LATE_WEIGHT: 30,      // cost points per late minute (heavy: a late plan cannot be locked in anyway)
  OVERTIME_WEIGHT: 2,   // each minute after 6:00 pm counts double
  WAIT_WEIGHT: 1,       // waiting for a window to open is paid idle time: it counts like driving
  SVC_BASE: 15,         // service minutes = 15 + 8 per eighth of a truck (+10 commercial)
  SVC_PER_EIGHTH: 8,
  SVC_COMMERCIAL: 10,
})

const EPS = 1e-6
const NO_LIMIT = 1e9
/** Drive-time matrix for a scenario: the base table, or the table with a day condition applied (canyon storm). */
const matrixCache = new Map()
export function matrixFor(condition) {
  if (!condition || !(condition.mult > 1)) return MATRIX
  const key = `${condition.mult}|${(condition.cities || []).join(',')}`
  let m = matrixCache.get(key)
  if (m) return m
  m = new Int16Array(MATRIX)
  const hit = new Set((condition.cities || []).map(cityIndex))
  for (let a = 0; a < CITY_COUNT; a++) for (let b = 0; b < CITY_COUNT; b++) {
    if (a !== b && (hit.has(a) || hit.has(b))) m[a * CITY_COUNT + b] = Math.round(MATRIX[a * CITY_COUNT + b] * condition.mult)
  }
  matrixCache.set(key, m)
  return m
}
/** Drive minutes between two city names under the scenario's day condition. */
export function legMinutes(scenario, a, b) {
  return matrixFor(scenario.condition)[cityIndex(a) * CITY_COUNT + cityIndex(b)]
}
/** Mid-job dump trips a job needs: a job of 9.5/8 needs 1, a job over 16/8 needs 2. A job that fits a truck needs none. */
export const midTrips = (size, cap = CONFIG.CAP) => (size > cap ? Math.ceil(size / cap - 1e-9) - 1 : 0)

export function serviceMinutes(size, type) {
  return Math.round(CONFIG.SVC_BASE + CONFIG.SVC_PER_EIGHTH * size + (type === 'commercial' ? CONFIG.SVC_COMMERCIAL : 0))
}

// ---------------------------------------------------------------------------
// compile: scenario JSON -> integer-indexed context (cached per scenario object; treat scenarios as immutable)
// ---------------------------------------------------------------------------
const cache = new WeakMap()

export function compile(scenario) {
  const hit = cache.get(scenario)
  if (hit) return hit
  const jobs = scenario.jobs, teams = scenario.teams
  const ctx = {
    sc: scenario,
    nJ: jobs.length,
    nT: teams.length,
    jobIds: jobs.map(j => j.id),
    teamIds: teams.map(t => t.id),
    jc: jobs.map(j => cityIndex(j.city)),
    js: jobs.map(j => Math.min(j.size, scenario.cap ?? CONFIG.CAP)),
    jo: jobs.map(j => Math.max(0, j.size - (scenario.cap ?? CONFIG.CAP))), // part of a job that does not fit one truck (TP)
    jt: jobs.map(j => midTrips(j.size, scenario.cap ?? CONFIG.CAP)), // mid-job dump trips (TP: 1, a job over two loads: 2)
    jr: jobs.map(j => { const cap = scenario.cap ?? CONFIG.CAP; return j.size > cap ? j.size - cap * midTrips(j.size, cap) : 0 }), // what is left on the truck after the last mid-job dump
    jsz: jobs.map(j => j.size),
    keyBase: jobs.length + 1,
    keyLen: Math.max(0, Math.floor(52 * Math.LN2 / Math.log(jobs.length + 1))),
    M: matrixFor(scenario.condition),
    jsv: jobs.map(j => j.svc ?? serviceMinutes(j.size, j.type)),
    ja: jobs.map(j => (j.window ? j.window[0] : 0)),
    jb: jobs.map(j => (j.window ? j.window[1] : NO_LIMIT)),
    shop: cityIndex(scenario.shop?.city ?? SHOP_CITY),
    ds: (scenario.dumpSites || []).map(s => cityIndex(s.city)),
    start: scenario.startMin ?? CONFIG.START,
    shiftEnd: scenario.shiftEnd ?? CONFIG.SHIFT_END,
    cap: scenario.cap ?? CONFIG.CAP,
    jid: new Map(jobs.map((j, i) => [j.id, i])),
    tid: new Map(teams.map((t, i) => [t.id, i])),
  }
  cache.set(scenario, ctx)
  return ctx
}

// ---------------------------------------------------------------------------
// Dumps. Every truck dumps its last load on the way home. In between, the cheapest set of dumps that never overfills
// the truck is chosen, with TIMING included: a dump that makes a window slip is not "cheap". A job bigger than a
// truck (TP) is worked in two parts: fill the truck, drive to the dump and back, then finish.
// fix = { n, flags, L, at, atShop } pins what a truck already did (curveball stage, see curveball.js):
//   n/flags: dump decisions after the first n stops are fixed; L: stops 0..L-1 are driven; at: the clock;
//   atShop: the truck has already finished its last dump and is driving home (or is home).
// ---------------------------------------------------------------------------
function dumpDetour(ctx, c, nx) {
  const d = (a, b) => ctx.M[a * CITY_COUNT + b]
  const ds = ctx.ds
  if (ds.length === 1) return [0, d(c, ds[0]) + d(ds[0], nx) - d(c, nx)]
  let bs = 0, bv = Infinity
  for (let k = 0; k < ds.length; k++) {
    const s = ds[k]
    const v = d(c, s) + d(s, nx) - d(c, nx)
    if (v < bv) { bv = v; bs = k }
  }
  return [bs, bv]
}
function nearestDump(ctx, c) {
  const d = (a, b) => ctx.M[a * CITY_COUNT + b]
  let bs = 0, bv = Infinity
  for (let k = 0; k < ctx.ds.length; k++) { const v = d(c, ctx.ds[k]); if (v < bv) { bv = v; bs = k } }
  return bs
}
// Dynamic program over "where does each load end". A label is (cost, time) after a dump; per node we keep a few
// non-dominated labels (cheaper AND earlier wins), so a cheap dump that makes a later window slip loses to a slightly
// dearer one that does not. Flat typed arrays: this runs for every route the solver tries.
const MAXL = 3
let CAP_N = 48
let LC = new Float64Array((CAP_N + 1) * MAXL), LT = new Float64Array((CAP_N + 1) * MAXL)
let LP = new Int32Array((CAP_N + 1) * MAXL), LF = new Int32Array((CAP_N + 1) * MAXL), CNT = new Int32Array(CAP_N + 1)
function growLabels(n) {
  if (n <= CAP_N) return
  CAP_N = n * 2
  LC = new Float64Array((CAP_N + 1) * MAXL); LT = new Float64Array((CAP_N + 1) * MAXL)
  LP = new Int32Array((CAP_N + 1) * MAXL); LF = new Int32Array((CAP_N + 1) * MAXL); CNT = new Int32Array(CAP_N + 1)
}
function putLabel(node, cost, time, pos, prev) {
  const base = node * MAXL, cnt = CNT[node]
  for (let i = 0; i < cnt; i++) if (LC[base + i] <= cost && LT[base + i] <= time) return
  let w = 0
  for (let i = 0; i < cnt; i++) { // drop labels the new one dominates
    if (cost <= LC[base + i] && time <= LT[base + i]) continue
    if (w !== i) { LC[base + w] = LC[base + i]; LT[base + w] = LT[base + i]; LP[base + w] = LP[base + i]; LF[base + w] = LF[base + i] }
    w++
  }
  if (w === MAXL) { // full: replace the dearest label if the new one is cheaper
    let worst = 0
    for (let i = 1; i < w; i++) if (LC[base + i] > LC[base + worst]) worst = i
    if (LC[base + worst] <= cost) { CNT[node] = w; return }
    w--; if (worst !== w) { LC[base + worst] = LC[base + w]; LT[base + worst] = LT[base + w]; LP[base + worst] = LP[base + w]; LF[base + worst] = LF[base + w] }
  }
  LC[base + w] = cost; LT[base + w] = time; LP[base + w] = pos; LF[base + w] = prev
  CNT[node] = w + 1
}
/** flags[i] is true when the truck dumps right after stop i. Trucks may return to the shop loaded (End of Day and
 *  consolidation handle that), so the last stop only dumps when it is cheaper. */
const HOME_LOADED = -2 // marks a final label that drove home without dumping
export function autoDumps(ctx, seq, fix = null) {
  const d = (a, b) => ctx.M[a * CITY_COUNT + b]
  const n = seq.length
  const flags = new Array(n).fill(false)
  if (!n) return flags
  const fixedN = fix ? Math.min(fix.n ?? 0, n) : 0
  let total = 0, pinnedDump = false
  for (let q = 0; q < n; q++) total += ctx.js[seq[q]]
  for (let q = 0; q < fixedN; q++) if (fix.flags[q]) pinnedDump = true
  if (total <= ctx.cap + EPS && !pinnedDump) return flags // everything fits: no dump needed
  growLabels(n)
  const Lk = fix ? (fix.L ?? -1) : -1, at = fix ? (fix.at ?? 0) : 0
  CNT.fill(0, 0, n + 1)
  LC[0] = 0; LT[0] = ctx.start; LP[0] = ctx.shop; LF[0] = -1; CNT[0] = 1
  const single = ctx.ds.length === 1
  for (let j = 0; j < n; j++) {
    const cnt = CNT[j]
    for (let li = 0; li < cnt; li++) {
      const slot = j * MAXL + li
      let time = LT[slot], pos = LP[slot], cost = LC[slot], load = 0
      for (let q = j; q < n; q++) {
        const job = seq[q], c = ctx.jc[job]
        if (fix && q === Lk) {
          if (fix.atShop && pos !== ctx.shop) { const h = d(pos, ctx.shop); cost += h; time += h; pos = ctx.shop }
          if (time < at) time = at
        } else if (fix && q === 0 && Lk === 0 && time < at) time = at
        const leg = d(pos, c)
        cost += leg; time += leg
        if (time < ctx.ja[job]) { cost += (ctx.ja[job] - time) * CONFIG.WAIT_WEIGHT; time = ctx.ja[job] } else if (time > ctx.jb[job]) cost += CONFIG.LATE_WEIGHT * (time - ctx.jb[job])
        time += ctx.jsv[job]; pos = c
        if (ctx.jo[job] > 0) {
          if (q > j) break // a job bigger than a truck needs an empty truck: dump before it
          const dl = d(c, ctx.ds[nearestDump(ctx, c)])
          const trips = ctx.jt[job]
          cost += trips * (2 * dl + CONFIG.DUMP_SERVICE); time += trips * (2 * dl + CONFIG.DUMP_SERVICE)
          load = ctx.jr[job]
        } else {
          load += ctx.js[job]
          if (load > ctx.cap + EPS) break
        }
        const pinned = q < fixedN
        if (q === n - 1 && (!pinned || !fix.flags[q])) { // last stop: drive home with whatever is on the truck
          const rl = d(c, ctx.shop), t3 = time + rl
          putLabel(n, cost + rl + CONFIG.OVERTIME_WEIGHT * Math.max(0, t3 - ctx.shiftEnd), t3, HOME_LOADED, slot)
        }
        if (!pinned || fix.flags[q]) {
          const nx = q < n - 1 ? ctx.jc[seq[q + 1]] : ctx.shop
          const k = single ? 0 : dumpDetour(ctx, c, nx)[0], s = ctx.ds[k], dl = d(c, s)
          let t2 = time + dl + CONFIG.DUMP_SERVICE, c2 = cost + dl + CONFIG.DUMP_SERVICE
          if (q === n - 1) {
            const rl = d(s, ctx.shop)
            t2 += rl; c2 += rl + CONFIG.OVERTIME_WEIGHT * Math.max(0, t2 - ctx.shiftEnd)
          }
          putLabel(q + 1, c2, t2, s, slot)
        }
        if (pinned && fix.flags[q]) break
      }
    }
  }
  const fc = CNT[n]
  if (!fc) { // pinned flags do not fit the jobs: fall back to dumping only when full
    let load = 0
    for (let q = 0; q < n; q++) {
      if (load + ctx.js[seq[q]] > ctx.cap + EPS && q > 0) flags[q - 1] = true, load = 0
      load += ctx.js[seq[q]]
    }
    return flags
  }
  let best = n * MAXL
  for (let i = 1; i < fc; i++) { const sl = n * MAXL + i; if (LC[sl] < LC[best] || (LC[sl] === LC[best] && LT[sl] < LT[best])) best = sl }
  for (let sl = best; sl > 0; sl = LF[sl]) if (!(sl === best && LP[sl] === HOME_LOADED)) flags[Math.floor(sl / MAXL) - 1] = true
  return flags
}
// ---------------------------------------------------------------------------
// Route evaluation. detail=false returns only the cost (fast path for the solver).
// minutes = drive + dump time + WAIT (paid idle time at a curb) + 2 x overtime. cost = minutes + 30 x late.
// ---------------------------------------------------------------------------
const EMPTY = () => ({ cost: 0, minutes: 0, drive: 0, dumpMin: 0, dumps: 0, late: 0, wait: 0, overtime: 0, finish: 0, returnDrive: 0, stops: [] })
export function evalRoute(ctx, seq, fix = null, detail = false) {
  const n = seq.length
  if (!n) {
    if (!detail) return 0
    const e = EMPTY(); e.finish = ctx.start; return e
  }
  if (!detail && !fix) { // the solver asks about the same routes again and again: remember the answers
    let memo = ctx.memo
    if (!memo) memo = ctx.memo = new Map()
    // a number key is much cheaper than seq.join(',') (this is the solver's hottest line); long routes fall back to a string
    let key
    if (n <= ctx.keyLen) { key = 0; for (let i = 0; i < n; i++) key = key * ctx.keyBase + seq[i] + 1 } else key = seq.join(',')
    let v = memo.get(key)
    if (v === undefined) {
      v = evalWithFlags(ctx, seq, autoDumps(ctx, seq, null), null, false)
      if (memo.size > 150000) memo.clear()
      memo.set(key, v)
    }
    return v
  }
  return evalWithFlags(ctx, seq, autoDumps(ctx, seq, fix), fix, detail)
}
/** Evaluate a route with an explicit dump decision per stop (used by evalRoute, and by tests that try every choice). */
export function evalWithFlags(ctx, seq, flags, fix = null, detail = false) {
  const d = (a, b) => ctx.M[a * CITY_COUNT + b]
  const n = seq.length
  let time = ctx.start, pos = ctx.shop, drive = 0, late = 0, wait = 0, load = 0, dumps = 0
  const Lk = fix ? (fix.L ?? -1) : -1, at = fix ? (fix.at ?? 0) : 0
  const stops = detail ? [] : null
  for (let i = 0; i < n; i++) {
    if (fix && i === Lk) {
      if (fix.atShop && pos !== ctx.shop) { const h = d(pos, ctx.shop); drive += h; time += h; pos = ctx.shop }
      if (time < at) time = at
    } else if (fix && i === 0 && Lk === 0 && time < at) time = at
    const j = seq[i], c = ctx.jc[j], leg = d(pos, c)
    drive += leg; time += leg
    const arrive = time
    let w = 0, lt = 0
    if (time < ctx.ja[j]) { w = ctx.ja[j] - time; time = ctx.ja[j] } else if (time > ctx.jb[j]) lt = time - ctx.jb[j]
    late += lt; wait += w
    const startWork = time
    time += ctx.jsv[j]; pos = c
    const mid = []
    if (ctx.jo[j] > 0) { // bigger than a truck: fill it, round trip to the dump, repeat, finish with the rest
      const k = nearestDump(ctx, c), dl = d(c, ctx.ds[k]), trips = ctx.jt[j]
      for (let m = 1; m <= trips; m++) {
        const part = Math.round(ctx.jsv[j] * m * ctx.cap / ctx.jsz[j])
        if (stops) mid.push({ kind: 'dump', siteId: ctx.sc.dumpSites[k].id, name: ctx.sc.dumpSites[k].name, city: ctx.sc.dumpSites[k].city, driveMin: 2 * dl, arrive: startWork + part + (m - 1) * (2 * dl + CONFIG.DUMP_SERVICE) + dl, depart: startWork + part + (m - 1) * (2 * dl + CONFIG.DUMP_SERVICE) + dl + CONFIG.DUMP_SERVICE, load: ctx.cap, midJob: true, jobId: ctx.jobIds[j] })
      }
      drive += 2 * dl * trips; time += trips * (2 * dl + CONFIG.DUMP_SERVICE); dumps += trips
      load = ctx.jr[j]
    } else load += ctx.js[j]
    if (stops) {
      stops.push({ kind: 'job', jobId: ctx.jobIds[j], city: ctx.sc.jobs[j].city, driveMin: leg, arrive, wait: w, late: lt, start: startWork, depart: time, load: Math.round(load * 100) / 100 })
      for (const m of mid) stops.push(m)
    }
    if (flags[i]) {
      const nx = i + 1 < n ? ctx.jc[seq[i + 1]] : ctx.shop
      const [k] = dumpDetour(ctx, c, nx)
      const s = ctx.ds[k], dl = d(c, s)
      drive += dl; time += dl
      const arr = time
      time += CONFIG.DUMP_SERVICE; pos = s; dumps++
      if (stops) {
        const site = ctx.sc.dumpSites[k]
        stops.push({ kind: 'dump', siteId: site.id, name: site.name, city: site.city, driveMin: dl, arrive: arr, depart: time, load: Math.round(load * 100) / 100, final: i === n - 1 })
      }
      load = 0
    }
  }
  const returnDrive = d(pos, ctx.shop)
  drive += returnDrive; time += returnDrive
  const overtime = Math.max(0, time - ctx.shiftEnd)
  const dumpMin = dumps * CONFIG.DUMP_SERVICE
  const minutes = drive + dumpMin + CONFIG.WAIT_WEIGHT * wait + CONFIG.OVERTIME_WEIGHT * overtime
  const cost = minutes + CONFIG.LATE_WEIGHT * late
  return detail ? { cost, minutes, drive, dumpMin, dumps, late, wait, overtime, finish: time, returnDrive, stops } : cost
}
// ---------------------------------------------------------------------------
// Plans: { routes: [{ teamId, jobIds }] }  <->  index arrays
// ---------------------------------------------------------------------------
export function emptyPlan(scenario) {
  return { routes: scenario.teams.map(t => ({ teamId: t.id, jobIds: [] })) }
}

/** Index form of a plan. Unknown and repeated job ids are skipped and reported. */
export function planToIdx(ctx, plan) {
  const routes = Array.from({ length: ctx.nT }, () => [])
  const seen = new Set(), unknown = [], duplicates = []
  for (const r of plan?.routes || []) {
    const t = ctx.tid.get(r.teamId)
    if (t === undefined) { unknown.push(...(r.jobIds || [])); continue }
    for (const id of r.jobIds || []) {
      const j = ctx.jid.get(id)
      if (j === undefined) unknown.push(id)
      else if (seen.has(j)) duplicates.push(id)
      else { seen.add(j); routes[t].push(j) }
    }
  }
  return { routes, seen, unknown, duplicates }
}

export function idxToPlan(ctx, routes) {
  return { routes: routes.map((r, t) => ({ teamId: ctx.teamIds[t], jobIds: r.map(j => ctx.jobIds[j]) })) }
}

/** Per-team locked counts and the pinned state (dump flags, clock, back-at-shop) from a `frozen` object (see curveball.js). */
export function frozenToCtx(ctx, frozen) {
  const L = new Array(ctx.nT).fill(0), fix = new Array(ctx.nT).fill(null)
  if (frozen) {
    ctx.teamIds.forEach((id, t) => {
      L[t] = frozen.locked?.[id] ?? 0
      fix[t] = { n: frozen.dumpFixed?.[id] ?? 0, flags: frozen.dumpsAfter?.[id] ?? [], L: L[t], at: frozen.at ?? 0, atShop: !!frozen.atShop?.[id] }
    })
  }
  return { L, fix }
}
/**
 * Evaluate a plan. Jobs not in the plan are ignored here (see issues()).
 * opts.frozen pins already-driven stops and their dumps (curveball stage).
 * Returns { cost, minutes, totals, teams: [{ teamId, name, stops, ... }], issues, canLockIn }.
 */
export function evaluate(scenario, plan, opts = {}) {
  const ctx = compile(scenario)
  const { routes, seen } = planToIdx(ctx, plan)
  const { fix } = frozenToCtx(ctx, opts.frozen)
  const totals = { drive: 0, dumpMin: 0, dumps: 0, late: 0, wait: 0, overtime: 0, minutes: 0, cost: 0 }
  const teams = routes.map((seq, t) => {
    const r = evalRoute(ctx, seq, fix[t], true)
    for (const k of Object.keys(totals)) totals[k] += r[k]
    return { teamId: ctx.teamIds[t], name: scenario.teams[t].name, jobIds: seq.map(j => ctx.jobIds[j]), jobCount: seq.length, ...r }
  })
  const unassigned = ctx.jobIds.filter((_, j) => !seen.has(j))
  const out = { cost: totals.cost, minutes: totals.minutes, totals, teams, unassigned }
  out.issues = issuesFrom(scenario, out, plan, ctx)
  out.canLockIn = !out.issues.some(i => i.blocking)
  return out
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

function issuesFrom(scenario, result, plan, ctx) {
  const out = []
  const planInfo = planToIdx(ctx, plan)
  for (const id of result.unassigned) {
    const job = scenario.jobs[ctx.jid.get(id)]
    out.push({ type: 'unassigned', blocking: true, jobId: id, text: `The ${job.sizeLabel ? job.sizeLabel + ' ' : ''}job in ${job.city} still needs a truck.` })
  }
  for (const id of planInfo.duplicates) out.push({ type: 'duplicate', blocking: true, jobId: id, text: 'A job is on the board twice.' })
  for (const id of planInfo.unknown) out.push({ type: 'unknown', blocking: true, jobId: id, text: 'The plan has a job that is not part of this day.' })
  for (const team of result.teams) {
    for (const s of team.stops) {
      if (s.kind === 'job' && s.late > 0) {
        out.push({ type: 'late', blocking: true, teamId: team.teamId, jobId: s.jobId, minutes: s.late, text: `${team.name} is ${s.late} min late to ${s.city}: fix it first.` })
      }
    }
    if (team.overtime > 0) {
      out.push({ type: 'overtime', blocking: false, teamId: team.teamId, minutes: team.overtime, text: `${team.name} finishes ${plural(team.overtime, 'min')} after 6:00 pm (overtime counts double).` })
    }
  }
  return out
}
