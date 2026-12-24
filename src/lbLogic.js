// Pure leaderboard helpers (no React, no network): which snapshot to show.
// Kept apart from leaderboardData.js so node tests can import it without Supabase.
import { denverWall } from './dates.js'
const pad = n => String(n).padStart(2, '0')
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
// Last day of the previous month, local time: "2026-11-30" in December.
export function lastMonthEnd(now = denverWall()) {
  return ymd(new Date(now.getFullYear(), now.getMonth(), 0))
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
// "2026-11-30" -> "November 2026"
export function monthLabel(periodDate) {
  const m = /^(\d{4})-(\d{2})/.exec(String(periodDate ?? ''))
  return m && MONTHS[+m[2] - 1] ? `${MONTHS[+m[2] - 1]} ${m[1]}` : ''
}
// ---------- snapshot selection ----------
// A snapshot with nobody on it, or nobody with a job yet (the 1st of the month).
export function snapshotIsEmpty(snap) {
  const e = snap?.entries
  return !Array.isArray(e) || e.length === 0 || e.every(x => !(x?.jobCount > 0))
}
// this_month: on the 1st the extension saves an empty board. Optionally show last month instead.
// Returns { snapshot, carriedOver: 'last_month' | null }.
export function pickThisMonth(thisSnap, lastSnap, carryOver = false) {
  if (carryOver && thisSnap && snapshotIsEmpty(thisSnap) && lastSnap && !snapshotIsEmpty(lastSnap)) return { snapshot: lastSnap, carriedOver: 'last_month' }
  return { snapshot: thisSnap ?? null, carriedOver: null }
}
// last_month: the exact month-end row, else the newest one, and say so.
// Returns { snapshot, fallback, expectedDate }.
export function pickLastMonth(exact, newestAny, expectedDate) {
  if (exact) return { snapshot: exact, fallback: false, expectedDate }
  return { snapshot: newestAny ?? null, fallback: !!newestAny, expectedDate }
}
