// DAY-OPS shared rules: attendance points, safety clips, Senior list, name checks.
// ONE place for the numbers. Pure: no React, no network, no imports.
//
// Used by: Attendance.jsx, Safety.jsx, DayPlanner (via dayPlanLogic.js).
// FOR THE HQ OWNER: hqLogic.js still has its own copies of ATT_TYPES, CLIP_TYPES, ATT_YELLOW,
// ATT_RED, CLIP_LIMIT, attPoints, clipCounts, clipMax, attColor, clipColor and matchSafetyMember.
// Replace them with `export { ... } from './dayOpsRules.js'` so every page agrees.
// tests/unit/dayops-rules.test.mjs checks that the two copies match today.
//
// Policy (do not change without the owner): NCNS 10, same day 4, 30+ late 2, late 1.
// Yellow at 6 points, red at 8. 3 clips of the SAME type = termination. Points do not expire.

export const ATT_TYPES = {
  ncns: { label: 'No Call No Show', points: 10 },
  same_day: { label: 'Same Day Call Out', points: 4 },
  late_30: { label: '30+ Min Late', points: 2 },
  late: { label: 'Late', points: 1 },
}
// Same data as a list, in the order the Log buttons show.
export const ATT_TYPE_LIST = Object.entries(ATT_TYPES).map(([value, t]) => ({ value, ...t }))
// Types that mean the person is not coming in.
export const ATT_NO_SHOW = ['same_day', 'ncns']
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
// Stored points first (what was true when it was logged), then the table.
export function attPoints(incs) {
  return (incs || []).reduce((s, i) => s + (typeof i.points === 'number' ? i.points : ATT_TYPES[i.type]?.points ?? 0), 0)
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
export const attTypeLabel = type => ATT_TYPES[type]?.label || type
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
// The clip type a person has the most of (first on a tie), or null when clean.
export function worstClipType(incs) {
  const counts = clipCounts(incs)
  let best = null
  for (const t of CLIP_TYPES) if (counts[t.value] > 0 && (!best || counts[t.value] > counts[best])) best = t.value
  return best
}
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
