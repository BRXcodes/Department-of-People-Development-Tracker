import { denverToday, mondayOf } from './dates.js'
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
// 'YYYY-MM-DD' -> local-midnight Date of that calendar day (never shifted by the time zone).
function localDate(str) {
  const [y, m, d] = str.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const pad = n => String(n).padStart(2, '0')
const toLocalStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
// Saved values are 'YYYY-MM-DD'; older saves are full ISO strings (instants).
export function parseWeekStart(saved) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(saved)) return localDate(saved)
  const d = new Date(saved)
  return Number.isNaN(d.getTime()) ? null : localDate(denverDayOfInstant(d))
}
function denverDayOfInstant(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}
export function getCurrentWeekLabel(startDate) {
  const start = startDate ? new Date(startDate) : getDefaultWeekStart()
  const end = new Date(start)
  end.setDate(start.getDate() + 6)
  const fmt = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return `${fmt(start)} – ${fmt(end)}`
}
/** Returns a map of day name -> "MM/DD" for the week starting from startDate */
export function getCurrentWeekDates(startDate) {
  const start = startDate ? new Date(startDate) : getDefaultWeekStart()
  const dates = {}
  DAYS.forEach((name, i) => {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    dates[name] = `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`
  })
  return dates
}
// Monday of the current Salt Lake week, whatever zone the phone is set to.
function getDefaultWeekStart() {
  return localDate(mondayOf(denverToday()))
}
export function getWeekStartForTeam(teamId) {
  const saved = localStorage.getItem(`week_start_${teamId}`)
  const date = saved ? parseWeekStart(saved) : null
  if (!date) return getDefaultWeekStart()
  // Normalize to Monday of that week in case a non-Monday was stored
  return localDate(mondayOf(toLocalStr(date)))
}
export function setWeekStartForTeam(teamId, date) {
  localStorage.setItem(`week_start_${teamId}`, toLocalStr(date))
}
export function uid() {
  const c = globalThis.crypto
  if (c?.randomUUID) return c.randomUUID()
  return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10)
}
