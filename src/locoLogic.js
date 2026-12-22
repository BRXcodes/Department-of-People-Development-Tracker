// Pure LOCO follow-up logic. No React, no network.
export const OPEN_STATUSES = ['scheduled', 'not_home', 'rescheduled']
export const isOpen = o => OPEN_STATUSES.includes(o.status)
// Only a real visit (or closing the lead) counts as "visited".
export const REAL_VISIT = ['visited', 'closed']
// Fields to save when the status changes. Not Home and Rescheduled never stamp a visit time.
export function statusPatch(opp, status, now = new Date()) {
  const patch = { status }
  if (REAL_VISIT.includes(status) && !opp.visited_at) patch.visited_at = now.toISOString()
  return patch
}
const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
// 'overdue' (open, appointment before today), 'today', or null.
export function dueState(opp, now = new Date()) {
  if (!isOpen(opp) || !opp.appointment_at) return null
  const t = Date.parse(opp.appointment_at)
  if (isNaN(t)) return null
  const day = startOfDay(now)
  if (t < day) return 'overdue'
  if (t < day + 86400000) return 'today'
  return null
}
// Overdue first, then today, then the rest by appointment (no time last).
export function sortFollowUp(opps, now = new Date()) {
  const rank = o => ({ overdue: 0, today: 1 }[dueState(o, now)] ?? 2)
  const at = o => (o.appointment_at ? Date.parse(o.appointment_at) : Infinity)
  return opps.map((o, i) => [o, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || at(a[0]) - at(b[0]) || a[1] - b[1]).map(x => x[0])
}
export function counts(opps, now = new Date()) {
  let open = 0, today = 0, overdue = 0
  for (const o of opps) {
    if (!isOpen(o)) continue
    open++
    const s = dueState(o, now)
    if (s === 'today') today++
    if (s === 'overdue') overdue++
  }
  return { open, today, overdue }
}
