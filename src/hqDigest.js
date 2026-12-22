// Monday digest: last week's numbers in one card and one copy-able text. Pure, no network.
// Only data that exists today. No truck revenue ranking (there is no truck-to-route join).
import { isCompletedJob, isResidentialJob, jobPrice, discountSummary, leaderRow, mergeLeaderEntries, RES_AJS_STANDARD, attPoints, attColor } from './hqLogic.js'
import { teamAjs } from './ajsCoach.js'

const pad = n => String(n).padStart(2, '0')
const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const parse = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d) }
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return fmt(d) }
const usd = n => `$${Math.round(n).toLocaleString('en-US')}`
const short = s => parse(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const rangeLabel = r => (r.start.slice(0, 7) === r.end.slice(0, 7) ? `${short(r.start)}-${parse(r.end).getDate()}` : `${short(r.start)}-${short(r.end)}`)

// Last full Mon..Sun before `todayStr` (a Monday returns the week that just ended).
export function weekRange(todayStr) {
  const d = parse(todayStr)
  const sinceMon = (d.getDay() + 6) % 7
  const start = addDays(todayStr, -(sinceMon + 7))
  return { start, end: addDays(start, 6) }
}
export const prevWeek = r => ({ start: addDays(r.start, -7), end: addDays(r.start, -1) })
export const inRange = (day, r) => !!day && String(day).slice(0, 10) >= r.start && String(day).slice(0, 10) <= r.end

// route_days rows -> completed company jobs in the range. AJS = mean crewPrice over residential jobs, once per job.
export function weekJobs(days, range) {
  const rows = []
  const active = new Set()
  for (const d of days || []) {
    if (!inRange(d.day, range)) continue
    for (const j of Array.isArray(d.jobs) ? d.jobs : []) {
      if (!isCompletedJob(j) || typeof j.p !== 'number') continue
      rows.push({ day: String(d.day).slice(0, 10), res: isResidentialJob(j), ...jobPrice(j) })
      active.add(String(d.day).slice(0, 10))
    }
  }
  const res = rows.filter(r => r.res)
  const ajs = res.length ? res.reduce((s, r) => s + r.crewPrice, 0) / res.length : null
  const ds = discountSummary(rows)
  return { jobs: rows.length, resJobs: res.length, days: active.size, ajs, discounts: { known: ds.known, count: ds.crew.count, total: ds.crew.total } }
}

// Snapshots for the end of a week. rows: leaderboard_snapshots { period, period_date, entries, captured_at }.
// Newest this_month row on or before `end` in the same month as `end`; else that month's last_month (final) row.
export function snapshotFor(rows, end) {
  const month = String(end).slice(0, 7)
  const newest = list => [...list].sort((a, b) => String(b.period_date).localeCompare(String(a.period_date)) || String(b.captured_at).localeCompare(String(a.captured_at)))[0] || null
  const cur = newest((rows || []).filter(r => r.period === 'this_month' && String(r.period_date).slice(0, 7) === month && r.period_date <= end))
  if (cur) return cur
  return newest((rows || []).filter(r => r.period === 'last_month' && String(r.period_date).slice(0, 7) === month && r.period_date <= end))
}
// Month-to-date ops numbers from one snapshot's entries (one row per person, merged).
export function snapshotTotals(snapshot) {
  if (!snapshot) return null
  const rows = mergeLeaderEntries(snapshot.entries || []).map(leaderRow)
  const sum = k => rows.reduce((s, r) => s + (r[k] || 0), 0)
  const jobs = sum('jobs'), res = sum('resJobs')
  const npsRows = rows.filter(r => r.nps != null && r.npsResponses > 0)
  const npsN = npsRows.reduce((s, r) => s + r.npsResponses, 0)
  const team = teamAjs(rows)
  return {
    asOf: snapshot.period_date, capturedAt: snapshot.captured_at,
    jobs, resJobs: res, resAjs: team.ajs,
    truckPlusShare: jobs ? sum('truckPlusCount') / jobs : null,
    oneSixthShare: jobs ? sum('oneSixthCount') / jobs : null,
    nps: npsN ? npsRows.reduce((s, r) => s + r.nps * r.npsResponses, 0) / npsN * 100 : null,
    reviews: sum('reviews'), cancels: sum('cancels'),
  }
}
// Week-over-week for ops numbers only when both snapshots are in the same month.
export function opsDelta(cur, base) {
  if (!cur || !base || String(cur.asOf).slice(0, 7) !== String(base.asOf).slice(0, 7) || cur.asOf === base.asOf) return null
  return { reviews: cur.reviews - base.reviews, cancels: cur.cancels - base.cancels }
}

const inWeek = (rows, range, f = r => r.date) => (rows || []).filter(r => inRange(f(r), range))
const typeLabel = { ncns: 'No Call No Show', same_day: 'Same Day', late_30: '30+ Late', late: 'Late' }

/**
 * Build the digest object. Inputs are plain arrays, any of them may be null when it could not be loaded
 * (that section then says so instead of showing zeros).
 */
export function buildDigest({ today, routeDays, snapshots, attMembers = [], attIncidents = null, safetyIncidents = null, safetyMembers = [], fleetTasks = null, coachingLogs = null, wins = null, now = Date.now() }) {
  const range = weekRange(today)
  const prior = prevWeek(range)
  const out = { range, label: rangeLabel(range), sections: {} }
  if (routeDays) {
    const w = weekJobs(routeDays, range), p = weekJobs(routeDays, prior)
    out.sections.jobs = w.jobs ? { ...w, prevAjs: p.ajs } : { empty: true }
  }
  if (snapshots) {
    const cur = snapshotTotals(snapshotFor(snapshots, range.end))
    const base = snapshotTotals(snapshotFor(snapshots, prior.end))
    out.sections.ops = cur ? { ...cur, delta: opsDelta(cur, base), stale: !cur.capturedAt || now - Date.parse(cur.capturedAt) > 36 * 3600000 } : { empty: true }
  }
  if (attIncidents && safetyIncidents) {
    const nameOf = Object.fromEntries(attMembers.map(m => [m.id, m.name]))
    for (const s of safetyMembers) nameOf[s.id] ||= s.name
    const a = inWeek(attIncidents, range), s = inWeek(safetyIncidents, range)
    const types = {}
    for (const i of a) types[i.type] = (types[i.type] || 0) + 1
    const names = [...new Set([...a, ...s].map(i => nameOf[i.employee_id]).filter(Boolean))]
    let yellow = 0, red = 0
    for (const m of attMembers) {
      const pts = attPoints(attIncidents.filter(i => i.employee_id === m.id))
      const c = attColor(pts)
      if (c === 'red') red++; else if (c === 'yellow') yellow++
    }
    out.sections.people = { attendance: a.length, safety: s.length, types, names, yellow, red }
  }
  if (fleetTasks) {
    const opened = fleetTasks.filter(t => t.reported_at && inRange(String(t.reported_at).slice(0, 10), range)).length
    const closed = fleetTasks.filter(t => t.resolved_at && inRange(String(t.resolved_at).slice(0, 10), range)).length
    const down = fleetTasks.filter(t => t.down && !t.resolved_at)
    out.sections.fleet = { opened, closed, down: down.length, downNames: down.map(t => t.truckName).filter(Boolean) }
  }
  if (coachingLogs) {
    const todayStr = today
    out.sections.coaching = {
      oneOnOnes: coachingLogs.filter(c => inRange(String(c.created_at || '').slice(0, 10), range)).length,
      overdue: coachingLogs.filter(c => !c.completed_at && c.follow_up_date && String(c.follow_up_date).slice(0, 10) < todayStr).length,
    }
  }
  if (wins) out.sections.wins = { count: inWeek(wins, range).length }
  return out
}

// Plain text for the owner's phone. Skips sections that did not load and says when data is old.
export function digestText(d, { asOf = null } = {}) {
  const L = []
  const stamp = d.sections.ops?.capturedAt ? ` (ops data as of ${new Date(d.sections.ops.capturedAt).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })})` : ''
  L.push(`Week of ${d.label}${asOf || stamp}`)
  const j = d.sections.jobs
  if (j && !j.empty) {
    const vs = j.prevAjs != null && j.ajs != null ? `, last wk ${usd(j.prevAjs)}` : ''
    L.push(`Jobs ${j.jobs} | Res AJS ${j.ajs != null ? usd(j.ajs) : 'n/a'} (goal ${usd(RES_AJS_STANDARD)}${vs})`)
    if (j.discounts.known) L.push(`Crew discounts: ${j.discounts.count} jobs, ${usd(j.discounts.total)} off`)
  } else if (j) L.push('No synced jobs for this week')
  const o = d.sections.ops
  if (o && !o.empty) {
    const pc = x => (x == null ? 'n/a' : `${(x * 100).toFixed(1)}%`)
    const parts = [`Truck+ ${pc(o.truckPlusShare)}`, `1/6 or less ${o.oneSixthShare == null ? 'n/a' : `${Math.round(o.oneSixthShare * 100)}%`}`, `NPS ${o.nps == null ? 'n/a' : Math.round(o.nps)}`]
    parts.push(o.delta ? `Reviews ${o.delta.reviews >= 0 ? '+' : ''}${o.delta.reviews}` : `Reviews ${o.reviews} MTD`)
    L.push(`${parts.join(' | ')}${o.delta ? '' : ' (month to date, no comparison)'}`)
  }
  const p = d.sections.people
  if (p) {
    const types = Object.entries(p.types).map(([k, n]) => `${typeLabel[k] || k} x${n}`).join(', ')
    L.push(`Attendance: ${p.attendance} incidents${types ? ` (${types})` : ''}. Safety: ${p.safety} clips. At limit: ${p.red}, close: ${p.yellow}`)
    if (p.names.length) L.push(`Who: ${p.names.join(', ')}`)
  }
  const f = d.sections.fleet
  if (f) L.push(`Fleet: ${f.opened} opened, ${f.closed} fixed, ${f.down} down${f.downNames.length ? ` (${f.downNames.join(', ')})` : ''}`)
  const c = d.sections.coaching
  if (c) L.push(`Coaching: ${c.oneOnOnes} 1-on-1s, ${c.overdue} follow-ups overdue${d.sections.wins ? `. Wins logged: ${d.sections.wins.count}` : ''}`)
  return L.join('\n')
}
