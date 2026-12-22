// Pure leaderboard helpers (no React, no network): snapshot selection, freshness, My Day.
// Kept apart from leaderboardData.js so node tests can import it without Supabase.
import { denverWall } from './dates.js'
import { RES_AJS_STANDARD, jobsToStandard } from './hqLogic.js'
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
// ---------- freshness ----------
export function agoText(iso, now = Date.now()) {
  const t = Date.parse(iso)
  if (!iso || isNaN(t)) return 'never'
  const mins = Math.max(0, Math.round((now - t) / 60000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 48) return `${hrs}h ago`
  return `${Math.round(hrs / 24)} days ago`
}
export const FRESH_HOURS = 26, STALE_HOURS = 72
// level: ok (< 26 h) | old (26 to 72 h) | stale (> 72 h or never synced). Times shown in Mountain time.
export function syncStatus(iso, now = Date.now()) {
  const t = Date.parse(iso)
  if (!iso || isNaN(t)) return { level: 'stale', hours: null, text: 'No stats synced yet' }
  const hours = (now - t) / 3600000
  const level = hours < FRESH_HOURS ? 'ok' : hours <= STALE_HOURS ? 'old' : 'stale'
  const when = new Date(t).toLocaleString('en-US', { timeZone: 'America/Denver', weekday: 'long', hour: 'numeric', minute: '2-digit' }).replace(',', '')
  return { level, hours, text: `Stats from ${when} (${agoText(iso, now)})` }
}
// ---------- team + my day ----------
// Res AJS for the whole team, weighted by residential jobs. rows = leaderRow() output.
export function teamAjs(rows) {
  const r = (rows || []).filter(x => x.resJobs > 0 && x.resAjs != null)
  const jobs = r.reduce((s, x) => s + x.resJobs, 0)
  return { ajs: jobs ? r.reduce((s, x) => s + x.resAjs * x.resJobs, 0) / jobs : null, resJobs: jobs, above: r.filter(x => x.aboveStandard).length, counted: r.length }
}
// Find "me" among merged rows: by ops id (key or any merged id), then by cleaned name.
export function matchMe(rows, meId, meName) {
  if (!Array.isArray(rows)) return null
  if (meId) {
    const hit = rows.find(r => r.key === meId || (r.ids || []).includes(meId))
    if (hit) return hit
  }
  const n = String(meName ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
  return n ? rows.find(r => r.name.toLowerCase().replace(/\s+/g, ' ') === n) ?? null : null
}
const money = v => `$${Math.round(v).toLocaleString('en-US')}`
// Trend sentence ("up 3 spots this week"), or ''.
export function trendText(trend) {
  if (!trend) return ''
  const bits = []
  if (trend.deltaRank) bits.push(`${trend.deltaRank > 0 ? 'up' : 'down'} ${Math.abs(trend.deltaRank)} spot${Math.abs(trend.deltaRank) === 1 ? '' : 's'}`)
  if (trend.deltaAjs != null && Math.abs(Math.round(trend.deltaAjs)) >= 1) bits.push(`res AJS ${trend.deltaAjs > 0 ? 'up' : 'down'} ${money(Math.abs(trend.deltaAjs))}`)
  return bits.length ? `${bits.join(', ')} since ${trend.sinceLabel || 'last week'}.`.replace(/^./, c => c.toUpperCase()) : ''
}
// One plain sentence for My Day. A one-job target above 3x the standard is not useful, so show the gap instead.
export function coachLine(row, trend = null) {
  if (!row) return ''
  let line
  if (!row.resJobs || row.resAjs == null) line = 'No residential jobs yet this month.'
  else if (row.resAjs >= RES_AJS_STANDARD) line = `You're ${money(row.resAjs - RES_AJS_STANDARD)} above ${money(RES_AJS_STANDARD)}. Keep it up.`
  else {
    const one = jobsToStandard(row, 1)
    line = one && one.each <= RES_AJS_STANDARD * 3
      ? `One job at ${money(one.each)} gets you to ${money(RES_AJS_STANDARD)}.`
      : `You're ${money(RES_AJS_STANDARD - row.resAjs)} under ${money(RES_AJS_STANDARD)}. A few solid jobs will close the gap.`
  }
  const t = trendText(trend)
  return t ? `${line} ${t}` : line
}
