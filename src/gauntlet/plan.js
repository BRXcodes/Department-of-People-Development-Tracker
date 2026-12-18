// Plan editing helpers for the UI. Plans are plain JSON and never mutated: every helper returns a new plan.
import { CONFIG, compile, evaluate, evalRoute, planToIdx, frozenToCtx, emptyPlan } from './engine.js'

export { emptyPlan }

const clonePlan = plan => ({ routes: plan.routes.map(r => ({ teamId: r.teamId, jobIds: [...r.jobIds] })) })

/** Plan with the job removed from whichever truck had it. */
export function unassign(plan, jobId) {
  const next = clonePlan(plan)
  for (const r of next.routes) r.jobIds = r.jobIds.filter(id => id !== jobId)
  return next
}

/**
 * Put a job on a truck at a position. `index` counts stops on that truck AFTER the job was taken off
 * its old spot (same meaning as insertionDeltas). Out-of-range indexes are clamped.
 * With opts.frozen (curveball stage), a move that touches locked stops returns null.
 */
export function moveJob(plan, jobId, teamId, index, opts = {}) {
  const frozen = opts.frozen
  if (frozen) {
    if (frozen.lockedJobIds?.includes(jobId)) return null
  }
  const next = unassign(plan, jobId)
  const route = next.routes.find(r => r.teamId === teamId)
  if (!route) return null
  const minIndex = frozen?.locked?.[teamId] ?? 0
  if (frozen && index < minIndex) return null
  route.jobIds.splice(Math.max(minIndex, Math.min(index, route.jobIds.length)), 0, jobId)
  return next
}

/** Move a stop one place earlier (-1) or later (+1) on its truck. Returns null if it cannot move. */
export function nudgeJob(plan, jobId, delta, opts = {}) {
  for (const r of plan.routes) {
    const i = r.jobIds.indexOf(jobId)
    if (i < 0) continue
    const to = i + delta
    if (to < 0 || to >= r.jobIds.length) return null
    return moveJob(plan, jobId, r.teamId, to, opts)
  }
  return null
}

export function assignedJobIds(plan) {
  return plan.routes.flatMap(r => r.jobIds)
}

export function unassignedJobs(scenario, plan) {
  const placed = new Set(assignedJobIds(plan))
  return scenario.jobs.filter(j => !placed.has(j.id))
}

/** Where a job currently sits: { teamId, index } or null. */
export function findJob(plan, jobId) {
  for (const r of plan.routes) {
    const i = r.jobIds.indexOf(jobId)
    if (i >= 0) return { teamId: r.teamId, index: i }
  }
  return null
}

/** Plain-sentence problems with a plan. Items with blocking:true stop the player from locking in. */
export function issues(scenario, plan, opts = {}) {
  return evaluate(scenario, plan, opts).issues
}

/** A plan can be locked in when every job has a truck and nobody arrives late. */
export function canLockIn(scenario, plan, opts = {}) {
  return evaluate(scenario, plan, opts).canLockIn
}

/**
 * Cost of putting `jobId` into every slot, for "+ Place here (+7 min)" labels.
 * The job is first taken off the plan (if it is on it); slot indexes are relative to that plan.
 * Slots: [{ teamId, index, delta, driveDelta, dumpsDelta, late, lateAdded, onTime }]
 *  delta      minutes added to the day (drive + dump time + doubled overtime), can be negative
 *  late       minutes late on that truck after the insert; onTime = late === 0
 * opts.frozen limits each truck to slots after its locked stops.
 */
export function insertionDeltas(scenario, plan, jobId, opts = {}) {
  const ctx = compile(scenario)
  const j = ctx.jid.get(jobId)
  if (j === undefined) throw new Error(`Gauntlet: unknown job ${jobId}`)
  const { routes } = planToIdx(ctx, unassign(plan, jobId))
  const { L, fix } = frozenToCtx(ctx, opts.frozen)
  const out = []
  routes.forEach((r, t) => {
    const base = evalRoute(ctx, r, fix[t], true)
    for (let p = L[t]; p <= r.length; p++) {
      const s = r.slice(0, p).concat(j, r.slice(p))
      const e = evalRoute(ctx, s, fix[t], true)
      out.push({
        teamId: ctx.teamIds[t], index: p,
        delta: e.minutes - base.minutes, driveDelta: e.drive - base.drive, dumpsDelta: e.dumps - base.dumps,
        late: e.late, lateAdded: e.late - base.late, onTime: e.late === 0,
      })
    }
  })
  return out
}

/** The cheapest slot by minutes plus the late penalty; ties go to the first truck and earliest position. */
export function cheapestSlot(slots) {
  const key = s => s.delta + CONFIG.LATE_WEIGHT * s.lateAdded
  let best = null
  for (const s of slots) if (!best || key(s) < key(best)) best = s
  return best
}
