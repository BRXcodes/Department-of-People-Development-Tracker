// Saves an in-progress scored run so a reload, phone sleep or app switch does not lose it. Pure: callers pass storage text in and out.
// Only job ids per truck are stored (the engine re-adds dumps and recomputes every number), so a record is about 0.5 KB.
export const RUN_KEY = 'gx_run'
export const RUN_VERSION = 1
const whoKey = s => String(s ?? '').replace(/[\s\u200B-\u200D\uFEFF]+/g, '').toLowerCase()
/** Every job id exists once, every truck exists. `extraIds` lets the curveball job through in the curveball stage. */
function planOk(scenario, plan, extraIds = []) {
  if (!plan || !Array.isArray(plan.routes)) return false
  const ids = new Set([...scenario.jobs.map(j => j.id), ...extraIds]), teams = new Set(scenario.teams.map(t => t.id)), seen = new Set()
  for (const r of plan.routes) {
    if (!r || !teams.has(r.teamId) || !Array.isArray(r.jobIds)) return false
    for (const id of r.jobIds) { if (!ids.has(id) || seen.has(id)) return false; seen.add(id) }
  }
  return true
}
const slim = p => p && { routes: p.routes.map(r => ({ teamId: r.teamId, jobIds: r.jobIds.filter(id => !String(id).startsWith('dump')) })) }
/** state: { stage: 'plan'|'curve', plan, lockedPlan?, curvePlan? } (plans are { routes: [{ teamId, jobIds }] }). */
export function encodeRun(scenario, mode, state, who = '', now = Date.now()) {
  return JSON.stringify({
    v: RUN_VERSION, seed: scenario.seed, sv: scenario.v, mode, who: whoKey(who), at: now,
    stage: state.stage, plan: slim(state.plan), lockedPlan: slim(state.lockedPlan), curvePlan: slim(state.curvePlan),
  })
}
/** Returns the saved state if it belongs to this exact scenario, mode and player and every id still exists; otherwise null. */
export function decodeRun(scenario, mode, text, who = '', now = Date.now(), maxAgeMs = 36 * 3600e3) {
  let r
  try { r = JSON.parse(text) } catch { return null }
  if (!r || typeof r !== 'object' || r.v !== RUN_VERSION || r.seed !== scenario.seed || r.sv !== scenario.v || r.mode !== mode) return null
  if (r.who !== whoKey(who)) return null
  if (!(now - r.at < maxAgeMs) || (r.stage !== 'plan' && r.stage !== 'curve')) return null
  if (!planOk(scenario, r.plan)) return null
  if (r.stage === 'curve') {
    if (!planOk(scenario, r.lockedPlan)) return null
    const cbId = scenario.curveball?.job?.id
    if (r.curvePlan && !planOk(scenario, r.curvePlan, cbId ? [cbId] : [])) return null
  }
  return { stage: r.stage, plan: r.plan, lockedPlan: r.lockedPlan || null, curvePlan: r.curvePlan || null }
}
/** Has the saved record anything worth resuming (a stored plan with at least one job, or the curveball stage)? */
export const hasProgress = s => !!s && (s.stage === 'curve' || s.plan.routes.some(r => r.jobIds.length > 0))
