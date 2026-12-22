// Curveball: part-way through the day a new job arrives. Everything already driven is frozen.
import { compile, evalRoute, autoDumps, evaluate, planToIdx, legMinutes } from './engine.js'
import { insertionDeltas, moveJob, cheapestSlot, findJob } from './plan.js'
import { solveScenario } from './solve.js'

/**
 * Freeze a plan at time `at` (minutes since midnight). A stop is locked once its truck has left the previous place for it
 * (it is driving there or working there): miles already driven cannot be undone. Dumps before the last locked stop are
 * pinned too. The clock matters: a truck leaves its last locked stop at max(when it was done, `at`), and a truck that
 * is already back at the shop (or driving home after its last dump) starts any new stop from the shop, so no inserted
 * stop can ever arrive before `at`.
 * Returns plain JSON:
 * { at, locked: {T1: 2}, lockedRoutes: {T1: ['j3','j7']}, lockedJobIds: [...],
 *   dumpFixed: {T1: 1}, dumpsAfter: {T1: [false, true, false]}, atShop: {T1: false} }
 */
export function freezePlan(scenario, plan, at) {
  const ctx = compile(scenario)
  const { routes } = planToIdx(ctx, plan)
  const frozen = { at, locked: {}, lockedRoutes: {}, lockedJobIds: [], dumpFixed: {}, dumpsAfter: {}, atShop: {} }
  routes.forEach((seq, t) => {
    const id = ctx.teamIds[t]
    const det = evalRoute(ctx, seq, null, true)
    let prevDep = ctx.start, L = 0, lastJobDepart = null, lastDump = null
    for (const s of det.stops) {
      if (s.midJob) continue // a mid-job dump is part of the job, not a place change
      if (s.kind === 'job') {
        if (prevDep <= at) { L++; lastJobDepart = s.depart; lastDump = null } else break
      } else if (L > 0) lastDump = s
      prevDep = s.depart
    }
    let fixed = L > 0 ? L - 1 : 0
    if (L > 0 && lastJobDepart <= at) fixed = L // the dump after the last locked stop has already been driven
    fixed = Math.max(0, Math.min(fixed, seq.length))
    frozen.locked[id] = L
    frozen.lockedRoutes[id] = seq.slice(0, L).map(j => ctx.jobIds[j])
    frozen.lockedJobIds.push(...frozen.lockedRoutes[id])
    frozen.dumpFixed[id] = fixed
    frozen.dumpsAfter[id] = autoDumps(ctx, seq)
    // Done with every stop and already back at the shop (from the last dump, or straight from the last job)?
    const lastStop = det.stops[det.stops.length - 1]
    frozen.atShop[id] = L > 0 && L === seq.length && !!lastStop && lastStop.depart + legMinutes(ctx.sc, lastStop.city, ctx.sc.shop.city) <= at
  })
  return frozen
}
/**
 * Begin the curveball stage from a locked-in plan.
 * Returns { scenario, plan, frozen, job, at }: use `scenario` (it now contains the new job, which is unassigned in `plan`)
 * for every evaluate/insertionDeltas/moveJob call from here on, passing { frozen }.
 */
export function startCurveball(scenario, plan) {
  if (!scenario.curveball) throw new Error('Gauntlet: this scenario has no curveball')
  const { at, job } = scenario.curveball
  const frozen = freezePlan(scenario, plan, at)
  const sc2 = { ...scenario, jobs: [...scenario.jobs, { ...job, curveball: true }], phase: 'curveball' }
  return { scenario: sc2, plan: { routes: plan.routes.map(r => ({ teamId: r.teamId, jobIds: [...r.jobIds] })) }, frozen, job, at }
}

function placement(scenario, plan, jobId, frozen) {
  const at = findJob(plan, jobId)
  if (!at) return null
  const route = plan.routes.find(r => r.teamId === at.teamId).jobIds
  const city = id => scenario.jobs.find(j => j.id === id).city
  const fromShop = at.index === 0 || (frozen?.atShop?.[at.teamId] && at.index === (frozen.locked?.[at.teamId] ?? -1))
  return {
    teamId: at.teamId, teamName: scenario.teams.find(t => t.id === at.teamId).name, index: at.index,
    prevCity: fromShop ? null : city(route[at.index - 1]),
    nextCity: at.index < route.length - 1 ? city(route[at.index + 1]) : null,
    fromShop: !!fromShop,
  }
}
const where = s => (s.prevCity && s.nextCity ? `between ${s.prevCity} and ${s.nextCity}`
  : s.prevCity ? `after ${s.prevCity}`
    : s.nextCity ? `before ${s.nextCity}` : 'as a new trip from the shop')
/**
 * Score the curveball stage. `planBefore` is the locked-in plan (new job unassigned), `planAfter` the player's edit.
 * The reference is the best plan found from the player's own frozen state: every stop already driven stays where it is, and
 * everything else (the new job and the stops not yet driven) may be re-planned across all trucks. It starts from the best
 * single placement of the new job and from the player's own plan, so it is never worse than either (`over` is 0 or more).
 * `bestInsertion` is still the best single placement, and `replanSaves` is what the full re-plan saves on top of it.
 * Throws if the locked stops were changed or the new job is not placed.
 */
export function scoreCurveball(sc2, planBefore, planAfter, frozen, opts = {}) {
  const ctx = compile(sc2)
  const cbJob = sc2.jobs.find(j => j.curveball)
  if (!cbJob) throw new Error('Gauntlet: scenario has no curveball job (use startCurveball)')
  const after = planToIdx(ctx, planAfter)
  if (!after.seen.has(ctx.jid.get(cbJob.id)) || after.seen.size !== ctx.nJ) throw new Error('Gauntlet: place every job, including the new one')
  for (const r of planAfter.routes) {
    const lock = frozen.lockedRoutes[r.teamId] || []
    if (lock.some((id, i) => r.jobIds[i] !== id)) throw new Error('Gauntlet: stops already driven cannot change')
  }
  const player = evaluate(sc2, planAfter, { frozen })
  const slots = insertionDeltas(sc2, planBefore, cbJob.id, { frozen })
  const slot = cheapestSlot(slots)
  const init = moveJob(planBefore, cbJob.id, slot.teamId, slot.index, { frozen })
  const insertion = { plan: init, result: evaluate(sc2, init, { frozen }) }
  insertion.cost = insertion.result.cost
  // the reference: re-plan everything not yet driven, from the best single placement and from the player's own plan
  let best = insertion
  if (opts.replan !== false) {
    const iters = opts.iters ?? 8
    for (const start of [init, planAfter]) {
      const r = solveScenario(sc2, { init: start, frozen, iters, seed: 7 })
      if (r.cost < best.cost - 1e-9) best = { plan: r.plan, result: r.result, cost: r.cost }
    }
    if (player.cost < best.cost - 1e-9) best = { plan: planAfter, result: player, cost: player.cost }
  }
  const over = Math.round(player.cost - best.cost)
  const replanSaves = Math.max(0, Math.round(insertion.cost - best.cost))
  const lockedStops = Object.values(frozen.locked).reduce((a, b) => a + b, 0)
  const bp = placement(sc2, best.plan, cbJob.id, frozen), pp = placement(sc2, planAfter, cbJob.id, frozen)
  return {
    over, kind: 'best-found', skill: 'curveball', replanSaves, replanPlan: best.plan,
    playerCost: player.cost, bestCost: best.cost, playerResult: player, bestResult: best.result, bestPlan: best.plan,
    bestInsertion: { teamId: slot.teamId, index: slot.index, delta: slot.delta, cost: insertion.cost },
    playerSlot: pp, bestSlot: bp, lockedStops,
    line: curveballLine({ over, player, best: best.result, pp, bp }),
    bonusLine: replanSaves >= 5 && over <= 0 ? `Re-planning the stops that were not yet driven saved ${replanSaves} min over the simplest placement.` : null,
  }
}
/** The exact parts of `over` (player minus best placement), in minutes: they add up to `over`. */
export function curveballParts(player, best) {
  const p = player.totals, b = best.totals
  return {
    driving: p.drive - b.drive,
    'dump trips': p.dumpMin - b.dumpMin,
    waiting: p.wait - b.wait,
    overtime: 2 * (p.overtime - b.overtime),
    lateness: 30 * (p.late - b.late),
  }
}
const signed = n => (n > 0 ? '+' : n < 0 ? '-' : '') + Math.abs(n)
function curveballLine({ over, player, best, pp, bp }) {
  const locked = 'Stops already driven are locked.'
  if (over === 0) return `Best move: ${pp.teamName}, ${where(pp)}. We found no cheaper way to fit it in. ${locked}`
  if (over < 0) return `You beat our best move by ${-over} min. ${locked}`
  const late = player.teams.flatMap(t => t.stops).find(s => s.kind === 'job' && s.late > 0)
  if (player.totals.late > best.totals.late && late) {
    return `${over} min more than the best move (${bp.teamName}, ${where(bp)}): it reaches ${late.city} ${late.late} min after the window closes. ${locked}`
  }
  const parts = Object.entries(curveballParts(player, best)).filter(([k, v]) => v !== 0 && k !== 'lateness')
    .map(([k, v]) => `${signed(v)} min of ${k}`)
  return `${over} min more than the best move (${bp.teamName}, ${where(bp)}): ${parts.join(', ') || 'a different order'} (adds up to ${over}). ${locked}`
}
