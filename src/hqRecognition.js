// Wins the data already shows. Suggestions only: a manager taps to log them. Pure, no network.
import { denverWall } from './dates.js'
import { RES_AJS_STANDARD, STREAK_MILESTONES } from './hqLogic.js'

export const REC = {
  minResJobs: 8,        // res AJS wins need this many res jobs
  upRatio: 1.15,        // "ajs_up": 15% above own recent average
  reviews: 5,
  npsTop: 0.9, npsMinResponses: 5, // nps is stored as 0..1
  noDiscountJobs: 10,
  streakWindowDays: 7,
  streakKeys: [30, 60, 90, 180, 365],
}
const money = n => `$${Math.round(n)}`
const monthName = (d = new Date()) => d.toLocaleDateString('en-US', { month: 'long' })

/**
 * @param emp       { id, name, streak (days, Infinity = never), myWins: [{ title, date }] }
 * @param perf      leaderRow for this month, or undefined
 * @param person    pdLogic buildHistory person ({ history: {monthKey: stats}, current }) or undefined
 * @param months    hist.months (oldest first)
 * @param discounts discountSummary(prices) or undefined
 * @param now       Date
 * @returns [{ key, title, note }] (already filtered against existing wins this month)
 */
export function suggestWins(emp, { perf, person, months = [], discounts, now = denverWall() } = {}) {
  const out = []
  const mon = monthName(now)
  const jobs = perf?.resJobs ?? 0
  if (perf && jobs >= REC.minResJobs && perf.resAjs != null) {
    const past = months.map(k => person?.history?.[k]).filter(s => s && s.resJobs >= REC.minResJobs && s.resAjs != null)
    if (perf.resAjs >= RES_AJS_STANDARD) {
      out.push({ key: 'ajs_above', title: `Res AJS above $${RES_AJS_STANDARD} in ${mon}`, note: `${money(perf.resAjs)} on ${jobs} res jobs` })
    }
    if (past.length >= 2 && perf.resAjs > Math.max(...past.map(s => s.resAjs))) {
      out.push({ key: 'ajs_pb', title: `Personal best res AJS in ${mon}`, note: `${money(perf.resAjs)}, best of ${past.length + 1} months` })
    }
    const last3 = past.slice(-3)
    if (last3.length === 3) {
      const avg = last3.reduce((s, x) => s + x.resAjs, 0) / 3
      if (perf.resAjs >= avg * REC.upRatio) out.push({ key: 'ajs_up', title: `Res AJS up ${Math.round((perf.resAjs / avg - 1) * 100)}% in ${mon}`, note: `${money(perf.resAjs)} vs ${money(avg)} average of the last 3 months` })
    }
  }
  if (emp.streak !== Infinity && emp.streak != null) {
    const hit = REC.streakKeys.filter(m => emp.streak >= m && emp.streak - m < REC.streakWindowDays).pop()
    if (hit && STREAK_MILESTONES.includes(hit)) out.push({ key: `streak_${hit}`, title: `${hit} days with no incidents`, note: '' })
  }
  if (perf && perf.reviews >= REC.reviews) out.push({ key: 'reviews_5', title: `${perf.reviews} Google reviews in ${mon}`, note: '' })
  if (perf && perf.nps != null && perf.nps >= REC.npsTop && perf.npsResponses >= REC.npsMinResponses) {
    out.push({ key: 'nps_top', title: `NPS ${Math.round(perf.nps * 100)} in ${mon}`, note: `${perf.npsResponses} survey responses` })
  }
  if (discounts?.known && perf && perf.resJobs >= REC.noDiscountJobs && discounts.crew.count === 0) {
    out.push({ key: 'no_discounts', title: `No crew discounts on ${perf.resJobs} jobs in ${mon}`, note: '' })
  }
  // De-dup: same title for this person this month, in any win already logged.
  const monthKey = localMonthKey(now)
  const have = new Set((emp.myWins || []).filter(w => String(w.date).slice(0, 7) === monthKey).map(w => String(w.title).trim().toLowerCase()))
  return out.filter(w => !have.has(w.title.toLowerCase()))
}
const localMonthKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

// All people -> [{ emp, wins: [...] }], most wins first. getCtx(emp) returns the suggestWins context.
export function allSuggestions(employees, getCtx, now = denverWall()) {
  return employees
    .map(emp => ({ emp, wins: suggestWins(emp, { ...getCtx(emp), now }) }))
    .filter(x => x.wins.length)
    .sort((a, b) => b.wins.length - a.wins.length || a.emp.name.localeCompare(b.emp.name))
}
// One line to paste in the team chat.
export const shoutText = (name, win) => `Shout-out to ${name.split(' ')[0]}: ${win.title}${win.note ? ` (${win.note})` : ''}. Nice work!`
