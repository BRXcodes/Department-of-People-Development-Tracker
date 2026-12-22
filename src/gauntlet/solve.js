// Solvers. Exact (every assignment and order) for small days, a deterministic heuristic for full days.
// The heuristic uses a seeded RNG and an iteration budget, never a clock, so every device gets the same answer.
import { compile, evalRoute, planToIdx, idxToPlan, frozenToCtx, evaluate } from './engine.js'
import { MATRIX, CITY_COUNT } from './data.js'
import { rng, shuffle } from './rng.js'

const d = (a, b) => MATRIX[a * CITY_COUNT + b]
const EPS = 1e-6

export const DEFAULT_ITERS = 25
/** Exact solving enumerates sum_k n!/(n-k)! orders. 8 jobs is about 110k route evaluations. */
export const EXACT_MAX_JOBS = 8

// ---------------------------------------------------------------------------
// Exact
// ---------------------------------------------------------------------------
export function canSolveExactly(scenario) {
  return scenario.jobs.length <= EXACT_MAX_JOBS
}

/** Best possible plan, found by trying every order of every subset and splitting subsets over trucks. */
export function solveExact(scenario) {
  const ctx = compile(scenario)
  const n = ctx.nJ, T = ctx.nT
  if (n > EXACT_MAX_JOBS) throw new Error(`Gauntlet: exact solve supports up to ${EXACT_MAX_JOBS} jobs`)
  const N = 1 << n
  // all trucks are identical, so one cost table serves every truck
  const cost = new Float64Array(N).fill(Infinity), order = new Array(N)
  cost[0] = 0; order[0] = []
  const cur = [], used = new Array(n).fill(false)
  const dfs = mask => {
    for (let j = 0; j < n; j++) {
      if (used[j]) continue
      used[j] = true; cur.push(j)
      const m = mask | (1 << j), c = evalRoute(ctx, cur, null, false)
      if (c < cost[m]) { cost[m] = c; order[m] = [...cur] }
      dfs(m)
      cur.pop(); used[j] = false
    }
  }
  dfs(0)
  const g = [], choice = []
  for (let t = 0; t < T; t++) {
    const ng = new Float64Array(N).fill(Infinity), ch = new Int32Array(N)
    for (let m = 0; m < N; m++) {
      for (let s = m; ; s = (s - 1) & m) {
        const prev = t ? g[t - 1][m ^ s] : (m ^ s ? Infinity : 0)
        const c = prev + cost[s]
        if (c < ng[m]) { ng[m] = c; ch[m] = s }
        if (s === 0) break
      }
    }
    g.push(ng); choice.push(ch)
  }
  const routes = new Array(T)
  let m = N - 1
  for (let t = T - 1; t >= 0; t--) { const s = choice[t][m]; routes[t] = order[s]; m ^= s }
  return { routes, cost: g[T - 1][N - 1] }
}

// ---------------------------------------------------------------------------
// Heuristic: regret insertion + local search + ruin and recreate
// ---------------------------------------------------------------------------
function makeEv(ctx, Ls, fixs) {
  return (t, s) => evalRoute(ctx, s, fixs[t], false)
}

function regretInsert(ctx, ev, routes, pool, Ls, rc) {
  pool = [...pool]
  while (pool.length) {
    let pick = -1, pickAt = null, pickRegret = -Infinity
    for (let pi = 0; pi < pool.length; pi++) {
      const j = pool[pi]
      let b1 = Infinity, b2 = Infinity, bt = -1, bp = -1
      for (let t = 0; t < ctx.nT; t++) {
        const r = routes[t]
        let tBest = Infinity, tPos = -1
        for (let p = Ls[t]; p <= r.length; p++) {
          const dl = ev(t, r.slice(0, p).concat(j, r.slice(p))) - rc[t]
          if (dl < tBest) { tBest = dl; tPos = p }
        }
        if (tBest < b1) { b2 = b1; b1 = tBest; bt = t; bp = tPos } else if (tBest < b2) b2 = tBest
      }
      const reg = (b2 === Infinity ? 1e6 : b2) - b1
      if (reg > pickRegret + EPS || (Math.abs(reg - pickRegret) <= EPS && j < pool[pick])) { pickRegret = reg; pick = pi; pickAt = [bt, bp] }
    }
    const j = pool.splice(pick, 1)[0], [t, p] = pickAt
    routes[t].splice(p, 0, j)
    rc[t] = ev(t, routes[t])
  }
}

function localSearch(ctx, ev, routes, Ls, rc) {
  let improved = true, guard = 0
  while (improved && guard++ < 200) {
    improved = false
    for (let a = 0; a < ctx.nT; a++) {
      for (let i = Ls[a]; i < routes[a].length; i++) {
        const j = routes[a][i]
        let done = false
        // relocate j to every other place
        const ra = routes[a].slice(0, i).concat(routes[a].slice(i + 1))
        const costA = ev(a, ra)
        for (let b = 0; b < ctx.nT && !done; b++) {
          const base = b === a ? ra : routes[b]
          for (let p = Ls[b]; p <= base.length; p++) {
            if (b === a && p === i) continue
            const nb = base.slice(0, p).concat(j, base.slice(p))
            const cb = ev(b, nb)
            const delta = b === a ? cb - rc[a] : costA + cb - rc[a] - rc[b]
            if (delta < -EPS) {
              if (b === a) { routes[a] = nb; rc[a] = cb } else { routes[a] = ra; routes[b] = nb; rc[a] = costA; rc[b] = cb }
              improved = done = true
              break
            }
          }
        }
        if (done) { i--; continue }
        // swap with a later job on this truck or any job on a later truck
        for (let b = a; b < ctx.nT && !done; b++) {
          for (let k = (b === a ? i + 1 : Ls[b]); k < routes[b].length; k++) {
            const sa = routes[a].slice(), sb = b === a ? sa : routes[b].slice()
            const x = sa[i], y = sb[k]
            sa[i] = y; sb[k] = x
            const ca = ev(a, sa), cb = b === a ? 0 : ev(b, sb)
            const delta = b === a ? ca - rc[a] : ca + cb - rc[a] - rc[b]
            if (delta < -EPS) {
              routes[a] = sa; rc[a] = ca
              if (b !== a) { routes[b] = sb; rc[b] = cb }
              improved = done = true
              break
            }
          }
        }
      }
      // reverse a stretch of this truck's route
      const r = routes[a]
      for (let i = Ls[a]; i < r.length - 1; i++) for (let k = i + 1; k < r.length; k++) {
        const s = routes[a].slice(0, i).concat(routes[a].slice(i, k + 1).reverse(), routes[a].slice(k + 1))
        const c = ev(a, s)
        if (c < rc[a] - EPS) { routes[a] = s; rc[a] = c; improved = true }
      }
      // move a run of 2-3 stops to another truck, either way round
      for (let len = 2; len <= 3; len++) for (let i = Ls[a]; i + len <= routes[a].length; i++) {
        const seg = routes[a].slice(i, i + len), ra = routes[a].slice(0, i).concat(routes[a].slice(i + len)), costA = ev(a, ra)
        let done = false
        for (let b = 0; b < ctx.nT && !done; b++) {
          if (b === a) continue
          for (let p = Ls[b]; p <= routes[b].length && !done; p++) for (const sg of [seg, [...seg].reverse()]) {
            const nb = routes[b].slice(0, p).concat(sg, routes[b].slice(p)), cb = ev(b, nb)
            if (costA + cb < rc[a] + rc[b] - EPS) { routes[a] = ra; routes[b] = nb; rc[a] = costA; rc[b] = cb; improved = done = true; break }
          }
        }
      }
    }
    // swap the tails of two trucks
    for (let a = 0; a < ctx.nT; a++) for (let b = a + 1; b < ctx.nT; b++) {
      for (let i = Ls[a]; i <= routes[a].length; i++) for (let k = Ls[b]; k <= routes[b].length; k++) {
        if (i === routes[a].length && k === routes[b].length) continue
        const na = routes[a].slice(0, i).concat(routes[b].slice(k)), nb = routes[b].slice(0, k).concat(routes[a].slice(i))
        const ca = ev(a, na), cb = ev(b, nb)
        if (ca + cb < rc[a] + rc[b] - EPS) { routes[a] = na; routes[b] = nb; rc[a] = ca; rc[b] = cb; improved = true }
      }
    }
  }
}

const sum = arr => arr.reduce((a, b) => a + b, 0)

/** Heuristic search on index routes. `init` may be a partial plan; `locked`/`fixed` come from frozenToCtx. */
export function solveHeuristic(ctx, opts = {}) {
  const Ls = opts.L || new Array(ctx.nT).fill(0)
  const fixs = opts.fix || new Array(ctx.nT).fill(null)
  const ev = makeEv(ctx, Ls, fixs)
  const routes = opts.init ? opts.init.map(r => [...r]) : Array.from({ length: ctx.nT }, () => [])
  const rc = routes.map((r, t) => ev(t, r))
  const placed = new Set(routes.flat())
  const pool = []
  for (let j = 0; j < ctx.nJ; j++) if (!placed.has(j)) pool.push(j)
  const rand = rng(opts.seed ?? 1), iters = opts.iters ?? DEFAULT_ITERS
  if (opts.diversify) { // a different starting plan: jobs in a random order, each into its cheapest place
    const order = shuffle(rand, pool)
    for (const j of order) {
      let bt = 0, bp = Ls[0], bd = Infinity, bv = 0
      for (let t = 0; t < ctx.nT; t++) for (let p = Ls[t]; p <= routes[t].length; p++) {
        const v = ev(t, routes[t].slice(0, p).concat(j, routes[t].slice(p)))
        if (v - rc[t] < bd - EPS) { bd = v - rc[t]; bt = t; bp = p; bv = v }
      }
      routes[bt].splice(bp, 0, j); rc[bt] = bv
    }
  } else regretInsert(ctx, ev, routes, pool, Ls, rc)
  localSearch(ctx, ev, routes, Ls, rc)
  let best = routes.map(r => [...r]), bestC = sum(rc)
  let cur = best.map(r => [...r]), curC = bestC

  for (let it = 0; it < iters; it++) {
    const R = cur.map(r => [...r]), rcc = R.map((r, t) => ev(t, r))
    const free = []
    R.forEach((r, t) => { for (let p = Ls[t]; p < r.length; p++) free.push(r[p]) })
    if (!free.length) break
    const seedJob = free[Math.floor(rand() * free.length)]
    const k = Math.min(free.length, 3 + Math.floor(rand() * 6))
    let removed
    if (rand() < 0.25) {
      const t = Math.floor(rand() * ctx.nT)
      removed = R[t].slice(Ls[t])
      if (!removed.length) removed = [seedJob]
    } else {
      // Draw the noise ONCE per job, then sort on a consistent key (ties by job index). A comparator that calls
      // rand() visits pairs in an engine-specific order (V8 TimSort vs JavaScriptCore merge sort), which made the
      // Daily differ between phones. This sort gives the same answer in every engine.
      removed = free
        .map(x => [ctx.M[ctx.jc[seedJob] * CITY_COUNT + ctx.jc[x]] + (rand() - 0.5) * 10, x])
        .sort((p, q) => p[0] - q[0] || p[1] - q[1])
        .slice(0, k)
        .map(p => p[1])
    }
    const gone = new Set(removed)
    for (let t = 0; t < R.length; t++) {
      R[t] = R[t].slice(0, Ls[t]).concat(R[t].slice(Ls[t]).filter(j => !gone.has(j)))
      rcc[t] = ev(t, R[t])
    }
    const cands = []
    {
      const R1 = R.map(r => [...r]), c1 = [...rcc]
      regretInsert(ctx, ev, R1, removed, Ls, c1)
      cands.push([R1, c1])
    }
    if (removed.length > 1) {
      for (let t = 0; t < ctx.nT; t++) {
        const R2 = R.map(r => [...r]), c2 = [...rcc]
        const byOpen = [...removed].sort((x, y) => ctx.ja[x] - ctx.ja[y] || x - y)
        for (const j of byOpen) {
          let bp = Ls[t], bv = Infinity
          for (let p = Ls[t]; p <= R2[t].length; p++) {
            const v = ev(t, R2[t].slice(0, p).concat(j, R2[t].slice(p)))
            if (v < bv) { bv = v; bp = p }
          }
          R2[t].splice(bp, 0, j); c2[t] = bv
        }
        cands.push([R2, c2])
      }
    }
    if (removed.length > 1) { // earliest window first, each into its cheapest place on any truck (builds sequences that respect windows)
      const R4 = R.map(r => [...r]), c4 = [...rcc]
      const byOpen = [...removed].sort((x, y) => ctx.ja[x] - ctx.ja[y] || x - y)
      for (const j of byOpen) {
        let bt = 0, bp = Ls[0], bd = Infinity, bv = 0
        for (let t = 0; t < ctx.nT; t++) for (let p = Ls[t]; p <= R4[t].length; p++) {
          const v = ev(t, R4[t].slice(0, p).concat(j, R4[t].slice(p)))
          if (v - c4[t] < bd - EPS) { bd = v - c4[t]; bt = t; bp = p; bv = v }
        }
        R4[bt].splice(bp, 0, j); c4[bt] = bv
      }
      cands.push([R4, c4])
    }
    let [R3, rc3] = cands[0], c3 = sum(rc3)
    for (const cd of cands) { const c = sum(cd[1]); if (c < c3) { c3 = c; R3 = cd[0]; rc3 = cd[1] } }
    for (let t = 0; t < R.length; t++) { R[t] = R3[t]; rcc[t] = rc3[t] }
    localSearch(ctx, ev, R, Ls, rcc)
    const c = sum(rcc)
    if (c <= curC * 1.02 + EPS) { cur = R; curC = c }
    if (c < bestC - EPS) { best = R.map(r => [...r]); bestC = c }
  }
  return { routes: best, cost: bestC }
}

/**
 * Several starts: the first is the regret-insertion start, the others are random-order cheapest-insertion starts
 * (seeds seed..seed+starts-1). Returns the cheapest { routes, cost } (first wins ties), or null if `firstCheck`
 * rejects the first result (the day generator uses that to throw bad days away early).
 */
export function solveMulti(ctx, opts = {}) {
  const starts = Math.max(1, opts.starts ?? 6)
  let best = null
  for (let k = 0; k < starts; k++) {
    const res = solveHeuristic(ctx, { init: opts.init, L: opts.L, fix: opts.fix, iters: opts.iters ?? DEFAULT_ITERS, seed: (opts.seed ?? 1) + k, diversify: k > 0 && !opts.init })
    if (!best || res.cost < best.cost - EPS) best = res
    if (k === 0 && opts.firstCheck && !opts.firstCheck(res)) return null
  }
  if (opts.polish > 0 && best) { // a last stretch of search from the best plan of all starts
    const res = solveHeuristic(ctx, { init: best.routes, L: opts.L, fix: opts.fix, iters: opts.polish, seed: (opts.seed ?? 1) + starts })
    if (res.cost < best.cost - EPS) best = res
  }
  return best
}
// ---------------------------------------------------------------------------
// Public entry
// ---------------------------------------------------------------------------
/**
 * Solve a scenario. opts: { mode: 'auto'|'exact'|'heuristic', iters, seed, init (plan), frozen }.
 * Returns { plan, result, cost, kind: 'optimal'|'best-found', iters }.
 * 'optimal' only when every order was tried; anything else is 'best-found'.
 */
export function solveScenario(scenario, opts = {}) {
  const ctx = compile(scenario)
  const mode = opts.mode ?? 'auto'
  const useExact = mode === 'exact' || (mode === 'auto' && canSolveExactly(scenario) && !opts.frozen && !opts.init)
  if (useExact) {
    const r = solveExact(scenario)
    const plan = idxToPlan(ctx, r.routes)
    return { plan, result: evaluate(scenario, plan), cost: r.cost, kind: 'optimal', iters: 0 }
  }
  const { L, fix } = frozenToCtx(ctx, opts.frozen)
  const init = opts.init ? planToIdx(ctx, opts.init).routes : null
  const r = opts.starts > 1
    ? solveMulti(ctx, { init, L, fix, starts: opts.starts, iters: opts.iters ?? DEFAULT_ITERS, seed: opts.seed ?? 1 })
    : solveHeuristic(ctx, { init, L, fix, iters: opts.iters ?? DEFAULT_ITERS, seed: opts.seed ?? 1 })
  const plan = idxToPlan(ctx, r.routes)
  return { plan, result: evaluate(scenario, plan, { frozen: opts.frozen }), cost: r.cost, kind: 'best-found', iters: opts.iters ?? DEFAULT_ITERS }
}
