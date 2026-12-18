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
  SVC_BASE: 15,         // service minutes = 15 + 8 per eighth of a truck (+10 commercial)
  SVC_PER_EIGHTH: 8,
  SVC_COMMERCIAL: 10,
})

const EPS = 1e-6
const NO_LIMIT = 1e9
const d = (a, b) => MATRIX[a * CITY_COUNT + b]

export function serviceMinutes(size, type) {
  return Math.round(CONFIG.SVC_BASE + CONFIG.SVC_PER_EIGHTH * Math.min(size, CONFIG.CAP) + (type === 'commercial' ? CONFIG.SVC_COMMERCIAL : 0))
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
    js: jobs.map(j => Math.min(j.size, CONFIG.CAP)),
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
// Automatic dumps. fix = { n, flags } pins the dump decision after the first n stops (used once miles are driven).
// ---------------------------------------------------------------------------
function dumpDetour(ctx, c, nx) {
  let bs = 0, bv = Infinity
  for (let k = 0; k < ctx.ds.length; k++) {
    const s = ctx.ds[k]
    const v = d(c, s) + d(s, nx) - d(c, nx)
    if (v < bv) { bv = v; bs = k }
  }
  return [bs, bv]
}

/** flags[i] is true when the truck dumps right after stop i. Cheapest set of dumps that never exceeds the truck. */
export function autoDumps(ctx, seq, fix = null) {
  const n = seq.length
  const flags = new Array(n).fill(false)
  if (!n) return flags
  const fixedN = fix ? Math.min(fix.n, n - 1) : 0
  let total = 0, pinnedDump = false
  for (let q = 0; q < n; q++) total += ctx.js[seq[q]]
  for (let q = 0; q < fixedN; q++) if (fix.flags[q]) pinnedDump = true
  if (total <= ctx.cap + EPS && !pinnedDump) return flags

  const f = new Array(n + 1).fill(Infinity), from = new Array(n + 1).fill(-1)
  f[0] = 0
  for (let j = 0; j < n; j++) {
    if (f[j] === Infinity) continue
    let load = 0
    for (let q = j; q < n; q++) {
      load += ctx.js[seq[q]]
      if (load > ctx.cap + EPS) break
      const pinned = q < fixedN
      if (!pinned || fix.flags[q]) {
        let c = f[j]
        if (q < n - 1) {
          const nx = ctx.jc[seq[q + 1]]
          c += dumpDetour(ctx, ctx.jc[seq[q]], nx)[1] + CONFIG.DUMP_SERVICE
        }
        if (c < f[q + 1]) { f[q + 1] = c; from[q + 1] = j }
      }
      if (pinned && fix.flags[q]) break
    }
  }
  if (f[n] === Infinity) { // pinned flags do not fit the jobs: fall back to dumping only when full
    let load = 0
    for (let q = 0; q < n; q++) {
      if (load + ctx.js[seq[q]] > ctx.cap + EPS && q > 0) flags[q - 1] = true, load = 0
      load += ctx.js[seq[q]]
    }
    return flags
  }
  for (let k = n; k > 0; k = from[k]) if (k < n) flags[k - 1] = true
  return flags
}

// ---------------------------------------------------------------------------
// Route evaluation. detail=false returns only the cost (fast path for the solver).
// ---------------------------------------------------------------------------
export function evalRoute(ctx, seq, fix = null, detail = false) {
  const n = seq.length
  if (!n) {
    return detail
      ? { cost: 0, minutes: 0, drive: 0, dumpMin: 0, dumps: 0, late: 0, wait: 0, overtime: 0, finish: ctx.start, returnDrive: 0, stops: [] }
      : 0
  }
  const flags = autoDumps(ctx, seq, fix)
  let time = ctx.start, pos = ctx.shop, drive = 0, late = 0, wait = 0, load = 0, dumps = 0
  const stops = detail ? [] : null
  for (let i = 0; i < n; i++) {
    const j = seq[i], c = ctx.jc[j], leg = d(pos, c)
    drive += leg; time += leg
    const arrive = time
    let w = 0, lt = 0
    if (time < ctx.ja[j]) { w = ctx.ja[j] - time; time = ctx.ja[j] } else if (time > ctx.jb[j]) lt = time - ctx.jb[j]
    late += lt; wait += w; load += ctx.js[j]
    const startWork = time
    time += ctx.jsv[j]; pos = c
    if (stops) stops.push({ kind: 'job', jobId: ctx.jobIds[j], city: ctx.sc.jobs[j].city, driveMin: leg, arrive, wait: w, late: lt, start: startWork, depart: time, load: Math.round(load * 100) / 100 })
    if (flags[i]) {
      const nx = i + 1 < n ? ctx.jc[seq[i + 1]] : ctx.shop
      const [k] = dumpDetour(ctx, c, nx)
      const s = ctx.ds[k], dl = d(c, s)
      drive += dl; time += dl
      const arr = time
      time += CONFIG.DUMP_SERVICE; pos = s; dumps++
      if (stops) {
        const site = ctx.sc.dumpSites[k]
        stops.push({ kind: 'dump', siteId: site.id, name: site.name, city: site.city, driveMin: dl, arrive: arr, depart: time, load: Math.round(load * 100) / 100 })
      }
      load = 0
    }
  }
  const returnDrive = d(pos, ctx.shop)
  drive += returnDrive; time += returnDrive
  const overtime = Math.max(0, time - ctx.shiftEnd)
  const dumpMin = dumps * CONFIG.DUMP_SERVICE
  const minutes = drive + dumpMin + CONFIG.OVERTIME_WEIGHT * overtime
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

/** Per-team locked counts and pinned dump flags from a `frozen` object (see curveball.js). */
export function frozenToCtx(ctx, frozen) {
  const L = new Array(ctx.nT).fill(0), fix = new Array(ctx.nT).fill(null)
  if (frozen) {
    ctx.teamIds.forEach((id, t) => {
      L[t] = frozen.locked?.[id] ?? 0
      const n = frozen.dumpFixed?.[id] ?? 0
      fix[t] = n > 0 ? { n, flags: frozen.dumpsAfter?.[id] ?? [] } : null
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
