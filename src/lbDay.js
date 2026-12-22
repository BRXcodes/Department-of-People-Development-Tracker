// Daily and weekly results from synced route_days. Pure.
// Credit rule: a job counts once for the team and once for each crew member on the truck.
import { denverWall } from './dates.js'
import { isCompletedJob, isResidentialJob, jobPrice, cleanLeaderName } from './hqLogic.js'
const pad = n => String(n).padStart(2, '0')
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export function yesterdayOf(now = denverWall()) { return ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)) }
// Last full Monday-to-Sunday week before `todayStr`. weekRange('2026-12-21') -> 2026-12-14..2026-12-20.
export function weekRange(todayStr) {
  const [y, m, d] = todayStr.split('-').map(Number)
  const t = new Date(y, m - 1, d)
  const sinceMon = (t.getDay() + 6) % 7 // Monday = 0
  const end = new Date(y, m - 1, d - sinceMon - 1)
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 6)
  return { start: ymd(start), end: ymd(end) }
}
const nameOf = c => { const [f, ...r] = String(c?.n || '').split(' '); return cleanLeaderName(f, r.join(' ')) }
// jobs of one day -> team totals plus one row per crew member (same cleaned name = same person).
export function dayResults(jobs) {
  const people = new Map()
  let all = 0, res = 0, sum = 0, crewOffCount = 0, crewOffTotal = 0, known = false
  for (const j of Array.isArray(jobs) ? jobs : []) {
    if (!isCompletedJob(j) || typeof j.p !== 'number') continue
    all++
    if (!isResidentialJob(j)) continue
    const p = jobPrice(j)
    res++; sum += p.crewPrice
    if (p.known) known = true
    if (p.crewOff > 0.5) { crewOffCount++; crewOffTotal += p.crewOff }
    for (const n of new Set((j.c || []).map(nameOf).filter(Boolean))) {
      const o = people.get(n.toLowerCase()) ?? { name: n, resJobs: 0, sum: 0, crewOffCount: 0, crewOffTotal: 0 }
      o.resJobs++; o.sum += p.crewPrice
      if (p.crewOff > 0.5) { o.crewOffCount++; o.crewOffTotal += p.crewOff }
      people.set(n.toLowerCase(), o)
    }
  }
  const rows = [...people.values()].map(o => ({ name: o.name, resJobs: o.resJobs, ajs: o.sum / o.resJobs, crewOffCount: o.crewOffCount, crewOffTotal: o.crewOffTotal }))
    .sort((a, b) => b.ajs - a.ajs || b.resJobs - a.resJobs || a.name.localeCompare(b.name))
  return { jobs: all, resJobs: res, ajs: res ? sum / res : null, crewOffCount, crewOffTotal, known, people: rows }
}
// route_days rows [{ day, jobs }] in [start, end] -> company totals once per job (not per crew member).
export function weekJobs(days, start, end) {
  const inRange = (days || []).filter(d => d?.day && (!start || d.day >= start) && (!end || d.day <= end))
  const t = { days: 0, jobs: 0, resJobs: 0, ajs: null, crewOffCount: 0, crewOffTotal: 0, byDay: [] }
  let sum = 0
  for (const d of inRange) {
    const r = dayResults(d.jobs)
    if (r.jobs) t.days++
    t.jobs += r.jobs; t.resJobs += r.resJobs; sum += r.ajs != null ? r.ajs * r.resJobs : 0
    t.crewOffCount += r.crewOffCount; t.crewOffTotal += r.crewOffTotal
    t.byDay.push({ day: d.day, jobs: r.jobs, resJobs: r.resJobs, ajs: r.ajs })
  }
  t.ajs = t.resJobs ? sum / t.resJobs : null
  t.byDay.sort((a, b) => (a.day < b.day ? -1 : 1))
  return t
}
// Newest snapshot with period_date on or before `date` (for week-over-week deltas). Never invents one.
export function snapshotOnOrBefore(snapshots, date) {
  return [...(snapshots || [])].filter(s => s?.period_date && s.period_date <= date).sort((a, b) => (a.period_date < b.period_date ? 1 : -1))[0] ?? null
}
