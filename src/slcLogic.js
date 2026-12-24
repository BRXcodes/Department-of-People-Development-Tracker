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
// Text from the Southwind bookmarklet -> rows { name, shifts[7], hours }. Needs name + 7 days (8+ columns); other lines are skipped.
export function parseSchedule(text) {
  const rows = []
  for (const line of String(text || '').split(/\r\n|\r|\n/)) {
    if (!line.trim()) continue
    const parts = splitCsvLine(line)
    const name = parts[0]
    if (name === 'Name' || name === 'All') continue // header and total rows
    if (parts.length < 8 || !name) continue
    const shifts = parts.slice(1, 8).map(s => (!s || s === 'Select Shift' ? null : s))
    rows.push({ name, shifts, hours: parseFloat(parts[8]) || 0 })
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name))
}
// "Truck Maitenence" (sic) in Southwind. Match loosely.
export const isMaintenanceShift = name => /truck\s*mai|maint/i.test(String(name || ''))
export function parseDay(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
// Which day column (0-6) is `date` in the week starting `weekStart`? null when it is another week.
export function dayColumn(weekStart, date) {
  if (!weekStart) return null
  const diff = Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()) - parseDay(weekStart)) / 86400000)
  return diff >= 0 && diff <= 6 ? diff : null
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
// Known shift order first, then anything else.
export const SHIFT_ORDER = ['6:30 Scenario', 'First Shift Ops', 'Morning lead', 'Morning Crew', 'Afternoon lead', 'Afternoon Crew', '2nd shift ops', 'Sunday Crew', 'Truck Maitenence']
export function shiftRank(name) {
  const i = SHIFT_ORDER.findIndex(s => s.toLowerCase() === String(name).toLowerCase())
  if (i >= 0) return i
  return isMaintenanceShift(name) ? SHIFT_ORDER.length - 1 : 98
}
