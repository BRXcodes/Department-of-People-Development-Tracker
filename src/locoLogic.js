// Pure LOCO logic. No React, no network.
// Only a real visit (or closing the lead) counts as "visited". Not Home and Rescheduled do not stamp a visit time.
export const REAL_VISIT = ['visited', 'closed']
// Fields to save when the status changes.
export function statusPatch(opp, status, now = new Date()) {
  const patch = { status }
  if (REAL_VISIT.includes(status) && !opp.visited_at) patch.visited_at = now.toISOString()
  return patch
}
