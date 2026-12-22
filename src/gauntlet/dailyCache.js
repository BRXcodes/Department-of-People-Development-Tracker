// Validates the Daily that was cached in localStorage before it is trusted (a bad cache must never crash the Gauntlet).
const isObj = v => v && typeof v === 'object' && !Array.isArray(v)
/** True when `c` is a usable { v, day, scenario, best } for this day and scenario version. */
export function validDailyCache(c, day, version) {
  if (!isObj(c) || c.day !== day || c.v !== version) return false
  const s = c.scenario, b = c.best
  if (!isObj(s) || !Array.isArray(s.jobs) || !s.jobs.length || !Array.isArray(s.teams) || !s.teams.length) return false
  if (!s.jobs.every(j => isObj(j) && typeof j.id === 'string' && typeof j.city === 'string')) return false
  if (!s.teams.every(t => isObj(t) && typeof t.id === 'string')) return false
  if (!isObj(b) || !Number.isFinite(b.cost) || !isObj(b.plan) || !Array.isArray(b.plan.routes) || !isObj(b.result) || !Array.isArray(b.result.teams)) return false
  if (!Array.isArray(s.dumpSites) || !s.dumpSites.length) return false
  return true
}
