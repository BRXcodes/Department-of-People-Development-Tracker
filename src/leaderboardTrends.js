// Trends from the daily month-to-date snapshots. Pure.
import { mergeLeaderEntries, leaderRow } from './hqLogic.js'
import { matchMe } from './lbLogic.js'
const dayNum = s => { const [y, m, d] = String(s).split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000 }
const shortDate = s => { const [, m, d] = String(s).split('-').map(Number); return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1] + ' ' + d }
// history: [{ period_date, entries }] (any order, same month). Merge and normalize each day once.
export function prepareHistory(history) {
  return (Array.isArray(history) ? history : [])
    .filter(h => h?.period_date && Array.isArray(h.entries) && h.entries.length)
    .map(h => ({ date: h.period_date, rows: mergeLeaderEntries(h.entries).map(leaderRow) }))
    .sort((a, b) => (a.date < b.date ? -1 : 1))
}
// Where was this person on each day? Skips days they are missing from (no interpolation).
export function pointsFor(prepared, row) {
  const out = []
  for (const day of prepared) {
    const r = matchMe(day.rows, row.key, row.name)
    if (r && r.resJobs > 0 && r.resAjs != null) out.push({ date: day.date, resAjs: r.resAjs, rank: r.rank, jobs: r.resJobs })
  }
  return out
}
// Baseline = latest snapshot on or before (latest date - daysBack), else the earliest of the month.
// Returns null with fewer than two points, or when the person is missing from the baseline day ("new").
export function trendFor(prepared, row, daysBack = 7) {
  if (!row || !prepared?.length) return null
  const last = prepared[prepared.length - 1].date
  const baseDay = [...prepared].reverse().find(d => dayNum(d.date) <= dayNum(last) - daysBack) ?? prepared[0]
  if (baseDay.date === last) return null
  const was = matchMe(baseDay.rows, row.key, row.name)
  const now = matchMe(prepared[prepared.length - 1].rows, row.key, row.name)
  const points = pointsFor(prepared, row)
  if (!was || !now || was.resAjs == null || now.resAjs == null || !was.resJobs) return null
  return {
    points, since: baseDay.date, sinceLabel: shortDate(baseDay.date),
    deltaAjs: now.resAjs - was.resAjs,
    deltaRank: was.rank != null && now.rank != null ? was.rank - now.rank : null, // positive = moved up
  }
}
// SVG polyline coordinates for a sparkline. Includes the standard as a reference y. Returns null under 2 points.
export function sparkline(points, standard, w = 120, h = 28) {
  if (!Array.isArray(points) || points.length < 2) return null
  const vals = points.map(p => p.resAjs).concat(standard)
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1
  const y = v => Math.round((h - 2 - ((v - lo) / span) * (h - 4)) * 10) / 10
  const x = i => Math.round((i / (points.length - 1)) * (w - 2) * 10) / 10 + 1
  return { line: points.map((p, i) => `${x(i)},${y(p.resAjs)}`).join(' '), standardY: y(standard), w, h }
}
