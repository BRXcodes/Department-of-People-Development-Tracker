// DAY-OPS shared rules: attendance points, safety clips, Senior list, name checks.
// ONE place for the numbers. Pure: no React, no network, no imports.
//
// Used by: Attendance.jsx, Safety.jsx, HQ and Profile (via hqLogic.js), DayPlanner (via dayPlanLogic.js).
//
// Policy (do not change without the owner): NCNS 10, same day 4, 30+ late 2, late 1.
// Yellow at 6 points, red at 8. 3 clips of the SAME type = termination.
// Attendance points roll off 90 days after the incident date (owner decision). Clips do not roll off.

export const ATT_TYPES = {
  ncns: { label: 'No Call No Show', points: 10 },
  same_day: { label: 'Same Day Call Out', points: 4 },
  late_30: { label: '30+ Min Late', points: 2 },
  late: { label: 'Late', points: 1 },
}
// Same data as a list, in the order the Log buttons show.
export const ATT_TYPE_LIST = Object.entries(ATT_TYPES).map(([value, t]) => ({ value, ...t }))
export const ATT_YELLOW = 6
export const ATT_RED = 8
export const CLIP_LIMIT = 3
export const CLIP_TYPES = [
  { value: 'seatbelt', label: 'Seatbelt Violation', short: 'Seatbelt' },
  { value: 'distracted', label: 'Distracted Driving', short: 'Distracted' },
  { value: 'backing', label: 'Backing Without a Spotter', short: 'Backing' },
]

// Senior crew. Hard-coded on purpose (owner decision): edit here, one place.
// Names are matched to the SLC Calendar like every other name.
export const SENIORS = ['Brandon Ernest', 'Braxton Case', 'Tohi Heimuli', 'Keaton Shunk', 'Ritchie Gutierrez']

// ---------- attendance ----------
export const ATT_ROLLOFF_DAYS = 90
// Today in Salt Lake City as YYYY-MM-DD (pure: Intl only).
const denverDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const addDaysIso = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const incPoints = i => (typeof i.points === 'number' ? i.points : ATT_TYPES[i.type]?.points ?? 0)
// The day an incident's points stop counting (incident date + 90 days), or null when the date is missing.
export function rolloffDate(inc) {
  const d = String(inc?.date || '').slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? addDaysIso(d, ATT_ROLLOFF_DAYS) : null
}
// Still counts today? Incidents with no date keep counting (never silently dropped).
export function isActiveIncident(inc, today = denverDay()) {
  const r = rolloffDate(inc)
  return r == null || today < r
}
// Points that count today: stored points first (what was true when it was logged), then the table. Rolled-off incidents are left out.
export function attPoints(incs, today = denverDay()) {
  return (incs || []).filter(i => isActiveIncident(i, today)).reduce((s, i) => s + incPoints(i), 0)
}
// The next roll-off: { date, points } summed over incidents dropping off that same day, or null.
export function nextRolloff(incs, today = denverDay()) {
  let date = null, points = 0
  for (const i of incs || []) {
    const r = rolloffDate(i)
    if (r == null || r <= today || !incPoints(i)) continue
    if (date == null || r < date) { date = r; points = incPoints(i) } else if (r === date) points += incPoints(i)
  }
  return date ? { date, points } : null
}
export function attColor(pts) {
  if (pts >= ATT_RED) return 'red'
  if (pts >= ATT_YELLOW) return 'yellow'
  return 'green'
}
export function attStatusLabel(pts) {
  const c = attColor(pts)
  return c === 'red' ? 'Critical' : c === 'yellow' ? 'Warning' : 'Good Standing'
}
// ---------- safety clips ----------
export function clipCounts(incs) {
  const counts = {}
  for (const t of CLIP_TYPES) counts[t.value] = 0
  for (const i of incs || []) if (counts[i.type] != null) counts[i.type]++
  return counts
}
export function clipMax(incs) {
  return Math.max(0, ...Object.values(clipCounts(incs)))
}
export function clipColor(count) {
  if (count >= CLIP_LIMIT) return 'red'
  if (count === CLIP_LIMIT - 1) return 'yellow'
  return 'green'
}
export function clipStatusLabel(count) {
  const c = clipColor(count)
  return c === 'red' ? 'Termination' : c === 'yellow' ? 'Final Warning' : 'Good Standing'
}
export const clipLabel = type => CLIP_TYPES.find(t => t.value === type)?.label || type
// ---------- names ----------
export const normName = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
// The existing list entry with the same name (trimmed, any case, extra spaces ignored), or null.
export function findDuplicate(name, list) {
  const n = normName(name)
  if (!n) return null
  return (list || []).find(p => normName(p.name) === n) || null
}
// Find the safety_members row for an attendance member: same id first, then same name.
export function matchSafetyMember(att, safetyMembers) {
  return (safetyMembers || []).find(s => s.id === att.id) || findDuplicate(att.name, safetyMembers) || null
}
