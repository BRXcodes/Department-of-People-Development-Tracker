// Dates for a Salt Lake City business: "today" is always the America/Denver calendar day,
// no matter what zone the phone or laptop is set to. Pure helpers plus one React hook.
// All date strings are 'YYYY-MM-DD'. Day math runs at noon UTC, so DST days cannot shift a result.
import { useEffect, useState } from 'react'

export const TZ = 'America/Denver'

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
const clockFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' })

/** Denver calendar day of an instant (Date, ISO string, or ms). Defaults to now. */
export function denverDayOf(when = new Date()) {
  const d = when instanceof Date ? when : new Date(when)
  if (Number.isNaN(d.getTime())) return ''
  return dayFmt.format(d)
}
export const denverToday = (now = new Date()) => denverDayOf(now)

const toUtcNoon = s => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d, 12))
}
const fromUtc = d => d.toISOString().slice(0, 10)

export function addDays(dateStr, n) {
  const d = toUtcNoon(dateStr)
  d.setUTCDate(d.getUTCDate() + n)
  return fromUtc(d)
}
/** Whole days from a to b (b - a). */
export function diffDays(a, b) {
  return Math.round((toUtcNoon(b) - toUtcNoon(a)) / 86400000)
}
/** Day of week for a date string: 0 = Sunday. */
export function dowOf(dateStr) {
  return toUtcNoon(dateStr).getUTCDay()
}
/** Monday on or before the given date. */
export function mondayOf(dateStr) {
  const dow = dowOf(dateStr)
  return addDays(dateStr, dow === 0 ? -6 : 1 - dow)
}
/** A Date whose local fields (getFullYear, getHours...) show the Denver wall clock. For code that reads local fields; not a real instant. */
export function denverWall(now = new Date()) {
  const [y, m, d] = denverDayOf(now).split('-').map(Number)
  const [h, mi, s] = clockFmt.format(now).split(':').map(Number)
  return new Date(y, m - 1, d, h, mi, s)
}
/** Milliseconds until the next Denver midnight (at least 1 second). */
export function msUntilDenverMidnight(now = new Date()) {
  const [h, m, s] = clockFmt.format(now).split(':').map(Number)
  const left = 86400 - (h * 3600 + m * 60 + s)
  return Math.max(1000, left * 1000 + 250)
}

/** Today's Denver date. Re-renders when the day changes, even if the app stays open overnight. */
export function useToday() {
  const [today, setToday] = useState(() => denverToday())
  useEffect(() => {
    let timer
    const check = () => setToday(prev => { const t = denverToday(); return t === prev ? prev : t })
    const arm = () => {
      clearTimeout(timer)
      // Cap at 1h so a sleeping phone or DST change cannot leave a long stale timer.
      timer = setTimeout(() => { check(); arm() }, Math.min(msUntilDenverMidnight(), 3600000))
    }
    const onVisible = () => { if (document.visibilityState === 'visible') { check(); arm() } }
    arm()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible) }
  }, [])
  return today
}
