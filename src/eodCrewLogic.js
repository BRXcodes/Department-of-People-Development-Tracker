// Who was in which truck (End of Day accountability). Pure: rows come from the eod_crew table.
// row = { day: 'YYYY-MM-DD', truck_id, truck_name, people: [names], set_by, set_at }
export const MAX_CREW = 4
export const EOD_DUE_HOUR = 18 // an assigned truck with no End of Day by 6 pm Denver gets flagged

export const crewNames = row => (row?.people || []).filter(Boolean)
export const crewLabel = row => crewNames(row).join(', ')

/** The row for one truck on one day, or null. */
export function crewFor(rows, truckId, day) {
  return (rows || []).find(r => r.truck_id === truckId && r.day === day) || null
}

/** Names already on a different truck that day: { name: truck_name }. Used to warn about double-booking. */
export function elsewhere(rows, truckId, day) {
  const out = {}
  for (const r of rows || []) if (r.day === day && r.truck_id !== truckId) for (const n of crewNames(r)) out[n.toLowerCase()] = r.truck_name
  return out
}

/** Toggle a name in a pick list (case-insensitive), capped at MAX_CREW. */
export function togglePerson(list, name) {
  const has = list.some(n => n.toLowerCase() === name.toLowerCase())
  if (has) return list.filter(n => n.toLowerCase() !== name.toLowerCase())
  return list.length >= MAX_CREW ? list : [...list, name]
}

/**
 * Is the End of Day missing for the newest day this truck had a crew?
 * `latestReportAt` = ISO time of the truck's newest End of Day (or null). `today` = Denver YYYY-MM-DD, `hour` = Denver hour 0-23.
 * Returns { day, people } or null. An earlier day with no report since is always missing; today's crew counts only after EOD_DUE_HOUR.
 * `dayOf(iso)` converts a timestamp to its Denver date (injected so this stays pure).
 */
export function missingEod(rows, truckId, latestReportAt, today, hour, dayOf) {
  const mine = (rows || []).filter(r => r.truck_id === truckId && crewNames(r).length && r.day <= today).sort((a, b) => (a.day < b.day ? 1 : -1))
  const row = mine[0]
  if (!row) return null
  if (row.day === today && hour < EOD_DUE_HOUR) return null
  const reported = latestReportAt ? dayOf(latestReportAt) : null
  // a report on or after the crew's day (EODs are often sent the next morning) counts
  if (reported && reported >= row.day) return null
  return { day: row.day, people: crewNames(row) }
}

/** The last `n` days of crew for one truck, newest first, empty days skipped. */
export function crewHistory(rows, truckId, n = 7) {
  return (rows || []).filter(r => r.truck_id === truckId && crewNames(r).length).sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, n)
}
