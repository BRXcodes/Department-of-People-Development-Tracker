// Pure schedule logic for the SLC calendar. No React, no network.
import { denverWall } from './dates.js'
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
// Split one CSV line. Handles "quoted, fields" and doubled quotes.
export function splitCsvLine(line) {
  const out = []
  let cur = '', q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++ }
      else if (c === '"') q = false
      else cur += c
    } else if (c === '"') q = true
    else if (c === ',') { out.push(cur); cur = '' }
    else cur += c
  }
  out.push(cur)
  return out.map(s => s.trim())
}
// Text from the Southwind bookmarklet -> { rows, skipped, warnings }. Needs name + 7 days (8+ columns).
export function parseSchedule(text) {
  const rows = [], skipped = [], warnings = []
  const lines = String(text || '').split(/\r\n|\r|\n/)
  lines.forEach((line, i) => {
    if (!line.trim()) return
    const parts = splitCsvLine(line)
    const name = parts[0]
    if (name === 'Name' || name === 'All') return // header and total rows
    if (parts.length < 8 || !name) { skipped.push(i + 1); return }
    const shifts = parts.slice(1, 8).map(s => (!s || s === 'Select Shift' ? null : s))
    const hours = parseFloat(parts[8]) || 0
    rows.push({ name, shifts, hours })
  })
  const seen = new Set()
  for (const r of rows) {
    if (seen.has(r.name)) warnings.push(`${r.name} appears twice`)
    seen.add(r.name)
  }
  rows.sort((a, b) => a.name.localeCompare(b.name))
  return { rows, skipped, warnings }
}
// "Truck Maitenence" (sic) in Southwind. Match loosely.
export const isMaintenanceShift = name => /truck\s*mai|maint/i.test(String(name || ''))
const pad = n => String(n).padStart(2, '0')
export const dateStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export function parseDay(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
export const dayIndexOf = d => (d.getDay() + 6) % 7 // 0 = Monday
export function mondayOf(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - dayIndexOf(x)); return dateStr(x) }
export const isMonday = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && parseDay(s).getDay() === 1
// Which day column (0-6) is `date` in the week starting `weekStart`? null when it is another week.
export function dayColumn(weekStart, date) {
  if (!weekStart) return null
  const diff = Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()) - parseDay(weekStart)) / 86400000)
  return diff >= 0 && diff <= 6 ? diff : null
}
// Everyone on a shift that matches `test` on this date. [] when the schedule is for another week.
export function onShiftToday(rows, weekStart, date, test = isMaintenanceShift) {
  const col = dayColumn(weekStart, date)
  if (col == null) return []
  return (rows || []).filter(r => r.shifts?.[col] && test(r.shifts[col])).map(r => r.name)
}
// Shifts still ahead this week, today included. A week that is over has none; a future week has all of them.
export function shiftsLeft(row, weekStart, date) {
  const col = dayColumn(weekStart, date)
  const start = col != null ? col : (!weekStart || parseDay(weekStart) > date ? 0 : 7)
  return row.shifts.slice(start).filter(Boolean).length
}
// Of the saved weeks, the one to show: the one containing today, else the newest week_start (then newest created_at).
export function pickWeek(rows, date = denverWall()) {
  const list = (rows || []).filter(r => r.week_start)
  const cmp = (a, b) => String(b.week_start).localeCompare(String(a.week_start)) || String(b.created_at || '').localeCompare(String(a.created_at || ''))
  const sorted = [...list].sort(cmp)
  return sorted.find(r => dayColumn(r.week_start, date) != null) || sorted[0] || (rows || [])[0] || null
}
// Every shift name present on one day, in a stable order (known order first, then A-Z).
export const SHIFT_ORDER = ['6:30 Scenario', 'First Shift Ops', 'Morning lead', 'Morning Crew', 'Afternoon lead', 'Afternoon Crew', '2nd shift ops', 'Sunday Crew', 'Truck Maitenence']
export function shiftRank(name) {
  const i = SHIFT_ORDER.findIndex(s => s.toLowerCase() === String(name).toLowerCase())
  if (i >= 0) return i
  return isMaintenanceShift(name) ? SHIFT_ORDER.length - 1 : 98
}
export function dayGroups(rows, col) {
  const g = {}
  for (const r of rows) { const s = r.shifts[col]; if (s) (g[s] ||= []).push(r.name) }
  return Object.keys(g).sort((a, b) => shiftRank(a) - shiftRank(b) || a.localeCompare(b)).map(shift => ({ shift, names: g[shift].sort() }))
}

// ---------- engine board ----------
export const ONE_ON_ONE_DAYS = 30
export function daysSinceDate(dateStr, now = Date.now()) {
  if (!dateStr) return null
  const [y, m, d] = dateStr.split('-').map(Number)
  return Math.floor((now - new Date(y, m - 1, d).getTime()) / 86400000)
}
// A person is overdue when never logged or last 1-on-1 was over 30 days ago.
export function engineDue(emps, now = Date.now()) {
  let overdue = 0, never = 0, noCert = 0
  for (const e of emps) {
    const d = daysSinceDate(e.last_one_on_one, now)
    if (d == null) { never++; overdue++ } else if (d > ONE_ON_ONE_DAYS) overdue++
    if (!e.cert_date) noCert++
  }
  return { overdue, never, noCert }
}
// Most overdue first. Never-logged people lead. Stable for ties.
export function sortByOverdue(emps, now = Date.now()) {
  const key = e => { const d = daysSinceDate(e.last_one_on_one, now); return d == null ? Infinity : d }
  return emps.map((e, i) => [e, i]).sort((a, b) => key(b[0]) - key(a[0]) || a[1] - b[1]).map(x => x[0])
}
