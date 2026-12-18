// Curveball: part-way through the day a new job arrives. Everything already driven is frozen.
import { compile, evalRoute, autoDumps, evaluate, planToIdx } from './engine.js'
import { insertionDeltas, moveJob, cheapestSlot, findJob } from './plan.js'
import { solveScenario } from './solve.js'
import { driveMinutes, SHOP_CITY } from './data.js'

/**
 * Freeze a plan at time `at` (minutes since midnight). A stop is locked when its truck left the previous place
 * at or before `at` (driving to it or working at it). Dumps before the last locked stop are pinned too.
 * A truck already driving home counts as still at its last stop.
 * Returns plain JSON:
 * { at, locked: {T1: 2}, lockedRoutes: {T1: ['j3','j7']}, lockedJobIds: [...],
 *   dumpFixed: {T1: 1}, dumpsAfter: {T1: [false, true, false]} }
 */
export function freezePlan(scenario, plan, at) {
  const ctx = compile(scenario)
  const { routes } = planToIdx(ctx, plan)
  const frozen = { at, locked: {}, lockedRoutes: {}, lockedJobIds: [], dumpFixed: {}, dumpsAfter: {} }
  routes.forEach((seq, t) => {
    const id = ctx.teamIds[t]
    const det = evalRoute(ctx, seq, null, true)
    let prevDep = ctx.start, L = 0, lastJobDepart = null
    for (const s of det.stops) {
      if (s.kind === 'job') {
        if (prevDep <= at) { L++; lastJobDepart = s.depart } else break
      }
      prevDep = s.depart
    }
    let fixed = L > 0 ? L - 1 : 0
    if (L > 0 && lastJobDepart <= at) fixed = L // the dump after the last locked stop has already been driven
    fixed = Math.max(0, Math.min(fixed, seq.length - 1))
    frozen.locked[id] = L
    frozen.lockedRoutes[id] = seq.slice(0, L).map(j => ctx.jobIds[j])
    frozen.lockedJobIds.push(...frozen.lockedRoutes[id])
    frozen.dumpFixed[id] = fixed
    frozen.dumpsAfter[id] = autoDumps(ctx, seq)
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

function placement(scenario, plan, jobId) {
  const at = findJob(plan, jobId)
  if (!at) return null
  const route = plan.routes.find(r => r.teamId === at.teamId).jobIds
  const city = id => scenario.jobs.find(j => j.id === id).city
  return {
    teamId: at.teamId, teamName: scenario.teams.find(t => t.id === at.teamId).name, index: at.index,
    prevCity: at.index > 0 ? city(route[at.index - 1]) : null,
    nextCity: at.index < route.length - 1 ? city(route[at.index + 1]) : null,
  }
}

const where = s => (s.prevCity && s.nextCity ? `between ${s.prevCity} and ${s.nextCity}`
  : s.prevCity ? `after ${s.prevCity}, then back to the shop`
    : s.nextCity ? `before ${s.nextCity}` : 'as a new trip from the shop')

const detourOf = (s, city) => {
  const a = s.prevCity ?? SHOP_CITY, b = s.nextCity ?? SHOP_CITY
  return driveMinutes(a, city) + driveMinutes(city, b) - driveMinutes(a, b)
}

/**
 * Score the curveball stage. `planBefore` is the locked-in plan (new job unassigned), `planAfter` the player's edit.
 * The reference is the cheapest single placement of the new job from the player's own frozen state (exact: every
 * slot is tried, kind 'optimal'). Re-ordering the free stops is allowed and can beat it (over < 0). What a full
 * re-sequence of the free stops could still have saved is reported separately as replanSaves/bonusLine, so
 * leftovers from the planning round are not charged twice.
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
  const best = { plan: init, result: evaluate(sc2, init, { frozen }) }
  best.cost = best.result.cost
  const over = Math.round(player.cost - best.cost)
  // bonus: what re-sequencing the stops that are not locked could still have saved on top of the best placement
  const replan = opts.replan === false ? null : solveScenario(sc2, { init, frozen, iters: opts.iters ?? 10, seed: 7 })
  const replanSaves = replan ? Math.max(0, Math.round(best.cost - replan.cost)) : 0

  const lockedStops = Object.values(frozen.locked).reduce((a, b) => a + b, 0)
  const bp = placement(sc2, best.plan, cbJob.id), pp = placement(sc2, planAfter, cbJob.id)
  return {
    over, kind: 'optimal', replanSaves, replanPlan: replan?.plan ?? null,
    playerCost: player.cost, bestCost: best.cost, playerResult: player, bestResult: best.result, bestPlan: best.plan,
    bestInsertion: { teamId: slot.teamId, index: slot.index, delta: slot.delta },
    playerSlot: pp, bestSlot: bp, lockedStops,
    line: curveballLine({ over, player, best: best.result, pp, bp, cbJob, lockedStops }),
    bonusLine: replanSaves >= 5 ? `Re-ordering the stops that were left could have saved ${replanSaves} more min.` : null,
  }
}

function curveballLine({ over, player, best, pp, bp, cbJob, lockedStops }) {
  const city = cbJob.city
  if (over <= 0) {
    const extra = over < 0 ? ` You beat our best move by ${-over} min.` : ''
    return `Best move: ${pp.teamName}, ${where(pp)}. ${lockedStops} stops were already underway, so that was the cheapest place left.${extra}`
  }
  const late = player.teams.flatMap(t => t.stops).find(s => s.kind === 'job' && s.late > 0)
  let why
  if (player.totals.late > best.totals.late && late) why = `it reaches ${late.city} ${late.late} min after the window closes`
  else if (player.totals.dumps > best.totals.dumps) why = 'it forces an extra dump trip'
  else if (pp.teamId !== bp.teamId || pp.prevCity !== bp.prevCity || pp.nextCity !== bp.nextCity) {
    const pd = detourOf(pp, city), bd = detourOf(bp, city)
    why = pd > bd
      ? `${pp.prevCity ?? 'the shop'} to ${city} to ${pp.nextCity ?? 'the shop'} is a ${pd} min detour vs ${bd} min for ${bp.teamName}`
      : 'the rest of that truck\'s day is left in a longer order'
  } else why = 'the rest of the day is left in a longer order'
  return `${over} min more than the best move (${bp.teamName}, ${where(bp)}): ${why}. You can't undo miles already driven.`
}

