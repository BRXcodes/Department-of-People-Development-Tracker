// Pure logic shared by HQ, Profile and Insights. No React, no network.

export const ATT_TYPES = {
  ncns: { label: 'No Call No Show', points: 10 },
  same_day: { label: 'Same Day Call Out', points: 4 },
  late_30: { label: '30+ Min Late', points: 2 },
  late: { label: 'Late', points: 1 },
}

export const CLIP_TYPES = [
  { value: 'seatbelt', label: 'Seatbelt Violation', short: 'Seatbelt' },
  { value: 'distracted', label: 'Distracted Driving', short: 'Distracted' },
  { value: 'backing', label: 'Backing Without a Spotter', short: 'Backing' },
]

export const ATT_YELLOW = 6
export const ATT_RED = 8
export const CLIP_LIMIT = 3

// ---------- dates (all local, date-only strings 'YYYY-MM-DD') ----------
export function parseDay(str) {
  const [y, m, d] = String(str).slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d)
}
export function todayStart() {
  const n = new Date()
  return new Date(n.getFullYear(), n.getMonth(), n.getDate())
}
export function toDayStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export function daysSince(str) {
  if (!str) return Infinity
  const d = parseDay(str)
  if (isNaN(d)) return Infinity
  return Math.round((todayStart() - d) / 86400000)
}
export function daysUntil(str) {
  return -daysSince(str)
}

// ---------- scoring ----------
export function attPoints(incs) {
  return incs.reduce((s, i) => s + (ATT_TYPES[i.type]?.points ?? i.points ?? 0), 0)
}

export function clipCounts(incs) {
  const counts = {}
  for (const t of CLIP_TYPES) counts[t.value] = 0
  for (const i of incs) if (counts[i.type] != null) counts[i.type]++
  return counts
}

export function clipMax(incs) {
  return Math.max(0, ...Object.values(clipCounts(incs)))
}

export function attColor(pts) {
  if (pts >= ATT_RED) return 'red'
  if (pts >= ATT_YELLOW) return 'yellow'
  return 'green'
}

export function clipColor(count) {
  if (count >= CLIP_LIMIT) return 'red'
  if (count === CLIP_LIMIT - 1) return 'yellow'
  return 'green'
}

export function worstColor(...colors) {
  if (colors.includes('red')) return 'red'
  if (colors.includes('yellow')) return 'yellow'
  return 'green'
}

// 0 (clean) to 100 (worst). Used for sorting within a color band.
export function riskScore(pts, maxClip) {
  const a = Math.min(100, (pts / ATT_RED) * 100)
  const s = Math.min(100, (maxClip / CLIP_LIMIT) * 100)
  return Math.round(Math.max(a, s) * 0.7 + Math.min(a, s) * 0.3)
}

// Days since the most recent incident of any kind. Infinity = never had one.
export function streakDays(incs) {
  if (!incs.length) return Infinity
  return Math.max(0, Math.min(...incs.map(i => daysSince(i.date))))
}

export const STREAK_MILESTONES = [14, 30, 60, 90, 180, 365]
export function nextMilestone(days) {
  if (days === Infinity) return null
  return STREAK_MILESTONES.find(m => m > days) ?? null
}

// Plain-language "how close to the edge" notes.
export function riskNotes(pts, counts) {
  const notes = []
  if (pts < ATT_RED) {
    const gap = ATT_RED - pts
    if (gap <= 2) notes.push(`${gap} pt${gap > 1 ? 's' : ''} from Critical attendance`)
  }
  for (const t of CLIP_TYPES) {
    const c = counts[t.value]
    if (c === CLIP_LIMIT - 1) notes.push(`${t.short} ${c}/${CLIP_LIMIT}: next one is termination`)
  }
  return notes
}

// ---------- patterns (attendance incidents only) ----------
export function detectPatterns(attIncs, windowDays = 60) {
  const flags = []
  const recent = attIncs.filter(i => daysSince(i.date) <= windowDays)

  const byDow = dow => recent.filter(i => parseDay(i.date).getDay() === dow)
  const mondays = byDow(1)
  if (mondays.length >= 3) flags.push(`${mondays.length} Monday incidents in ${windowDays} days`)
  const fridays = byDow(5)
  if (fridays.length >= 3) flags.push(`${fridays.length} Friday incidents in ${windowDays} days`)

  const last14 = attIncs.filter(i => daysSince(i.date) <= 14)
  if (last14.length >= 3) flags.push(`${last14.length} incidents in the last 14 days`)

  const now = new Date()
  const thisKey = toDayStr(new Date(now.getFullYear(), now.getMonth(), 1)).slice(0, 7)
  const lastKey = toDayStr(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0, 7)
  const thisMonth = attIncs.filter(i => String(i.date).slice(0, 7) === thisKey).length
  const lastMonth = attIncs.filter(i => String(i.date).slice(0, 7) === lastKey).length
  if (lastMonth > 0 && thisMonth >= lastMonth * 2) {
    flags.push(`Incidents doubled vs last month (${lastMonth} to ${thisMonth})`)
  }
  return flags
}

// ---------- chart buckets ----------
export function monthlyBuckets(incs, n = 6) {
  const now = new Date()
  const out = []
  for (let k = n - 1; k >= 0; k--) {
    const d = new Date(now.getFullYear(), now.getMonth() - k, 1)
    const key = toDayStr(d).slice(0, 7)
    out.push({
      key,
      label: d.toLocaleDateString('en-US', { month: 'short' }),
      count: incs.filter(i => String(i.date).slice(0, 7) === key).length,
    })
  }
  return out
}

// Monday-first: [Mon, Tue, ... Sun]
export function weekdayBuckets(incs) {
  const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  const counts = [0, 0, 0, 0, 0, 0, 0]
  for (const i of incs) counts[(parseDay(i.date).getDay() + 6) % 7]++
  return labels.map((label, idx) => ({ label, count: counts[idx] }))
}

// Find the safety_members row for an attendance member: same id first, then same name.
export function matchSafetyMember(att, safetyMembers) {
  return (
    safetyMembers.find(s => s.id === att.id) ||
    safetyMembers.find(s => s.name.trim().toLowerCase() === att.name.trim().toLowerCase()) ||
    null
  )
}

export function initials(name) {
  return name.split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase()
}

// ---------- task boards ----------
const firstName = s => s.trim().toLowerCase().split(/\s+/)[0]

// Link task-board members (often first names only) to attendance people.
// Rule: exact full name first, then a first name that matches exactly one person.
// Ambiguous or unknown names stay unlinked instead of guessing.
// Returns { byMember: { memberId: attId }, unlinked: [{ member, reason, candidates }] }
export function linkTaskMembers(boardMembers, attMembers) {
  const byMember = {}
  const unlinked = []
  for (const m of boardMembers) {
    const n = m.name.trim().toLowerCase()
    const exact = attMembers.filter(a => a.name.trim().toLowerCase() === n)
    if (exact.length === 1) { byMember[m.id] = exact[0].id; continue }
    const isFirstOnly = n.split(/\s+/).length === 1
    const byFirst = isFirstOnly ? attMembers.filter(a => firstName(a.name) === n) : []
    if (byFirst.length === 1) { byMember[m.id] = byFirst[0].id; continue }
    unlinked.push({
      member: m,
      reason: byFirst.length > 1 ? 'ambiguous' : 'no match',
      candidates: byFirst.map(a => a.name),
    })
  }
  return { byMember, unlinked }
}

export function weekBounds(today = todayStart()) {
  const mon = new Date(today)
  mon.setDate(today.getDate() - ((today.getDay() + 6) % 7))
  const sun = new Date(mon)
  sun.setDate(mon.getDate() + 6)
  return { start: toDayStr(mon), end: toDayStr(sun) }
}

// Task stats for one person. Only explicit 'missed' marks count as missed;
// an unchecked past day is "unchecked", since boards get reset and history is cleared.
export function taskStats(tasks) {
  const today = toDayStr(todayStart())
  const { start, end } = weekBounds()
  const dated = d => /^\d{4}-\d{2}-\d{2}$/.test(d)
  let weekTotal = 0, weekDone = 0, weekMissed = 0, missed30 = 0
  const dueToday = []
  for (const t of tasks) {
    for (const d of (t.days || []).filter(dated)) {
      const status = t.completions?.[d]
      if (d >= start && d <= end) {
        weekTotal++
        if (status === 'done') weekDone++
        if (status === 'missed') weekMissed++
      }
      if (status === 'missed' && daysSince(d) <= 30 && daysSince(d) >= 0) missed30++
      if (d === today) dueToday.push({ task: t, done: status === 'done' })
    }
  }
  return { weekTotal, weekDone, weekMissed, missed30, dueToday, total: tasks.length }
}

// ---------- leaderboard (synced from ops.1800gotjunk.com) ----------
export const RES_AJS_STANDARD = 494

// Ops appends role tags to last names: "Heimulittm", "FuentesTTM2". Remove them.
export function cleanLeaderName(first = '', last = '') {
  const l = String(last).replace(/ttm\d*$/i, '').trim()
  return `${String(first).trim()} ${l}`.trim()
}

// Link leaderboard rows to attendance people.
// Order: exact full name, then first name + same first 3 letters of last name, then a unique first name.
export function linkLeaderboard(entries, attMembers) {
  const norm = s => s.trim().toLowerCase().replace(/\s+/g, ' ')
  const parts = s => norm(s).split(' ')
  const byEntry = {}
  const unlinked = []
  for (const e of entries) {
    const name = cleanLeaderName(e.firstName, e.lastName)
    const [f, ...rest] = parts(name)
    const l = rest.join(' ')
    const exact = attMembers.filter(a => norm(a.name) === norm(name))
    let hit = exact.length === 1 ? exact[0] : null
    if (!hit && l.length >= 3) {
      const near = attMembers.filter(a => { const [af, ...ar] = parts(a.name); return af === f && ar.join(' ').slice(0, 3) === l.slice(0, 3) })
      if (near.length === 1) hit = near[0]
    }
    if (!hit) {
      const first = attMembers.filter(a => parts(a.name)[0] === f)
      if (first.length === 1) hit = first[0]
    }
    if (!hit && rest.length) {
      // Nickname + middle name: "Leo Rodriguez" -> "Leonardo Veloz Rodriguez".
      // Same last word, and one first name starts with the other (3+ letters). Must be unique.
      const lastWord = rest[rest.length - 1]
      const nick = attMembers.filter(a => {
        const ap = parts(a.name)
        const af = ap[0]
        return ap.length > 1 && ap[ap.length - 1] === lastWord && Math.min(af.length, f.length) >= 3 && (af.startsWith(f) || f.startsWith(af))
      })
      if (nick.length === 1) hit = nick[0]
    }
    if (hit) byEntry[e.serviceResourceId || name] = hit.id
    else unlinked.push(name)
  }
  return { byEntry, unlinked }
}

const pct = x => (x && typeof x.percentage === 'number' ? x.percentage : null)

// Normalize one ops entry into the fields the app shows.
export function leaderRow(e) {
  const resJobs = e.residentialJobCount || 0
  const ajs = typeof e.resAjs === 'number' ? e.resAjs : null
  const needed = ajs == null ? null : Math.ceil(RES_AJS_STANDARD * (resJobs + 1) - ajs * resJobs)
  return {
    key: e.serviceResourceId || cleanLeaderName(e.firstName, e.lastName),
    name: cleanLeaderName(e.firstName, e.lastName),
    title: e.title || '',
    rank: e.rank ?? null,
    jobs: e.jobCount || 0,
    resJobs,
    comJobs: Math.max(0, (e.jobCount || 0) - resJobs),
    resAjs: ajs,
    aboveStandard: ajs != null && resJobs > 0 && ajs >= RES_AJS_STANDARD,
    nextJobNeeded: resJobs === 0 ? null : needed,
    truckPlus: pct(e.truckPlus),
    oneSixth: pct(e.oneSixthOrLess),
    reviews: e.googleReviews?.count ?? 0,
    reviewRate: pct(e.googleReviews),
    nps: typeof e.nps === 'number' ? e.nps : null,
    npsResponses: e.npsResponseCount ?? 0,
    cancels: e.onsiteCancellations?.count ?? 0,
    cancelRate: pct(e.onsiteCancellations),
    // Revenue: total and residential come from ops; commercial is the difference.
    // null when the snapshot was synced before revenue was included.
    revenue: typeof e.revenue === 'number' ? e.revenue : null,
    resRevenue: typeof e.residentialRevenue === 'number' ? e.residentialRevenue : null,
    comRevenue: typeof e.revenue === 'number' && typeof e.residentialRevenue === 'number' ? Math.max(0, e.revenue - e.residentialRevenue) : null,
    truckPlusCount: e.truckPlus?.count ?? 0,
    oneSixthCount: e.oneSixthOrLess?.count ?? 0,
    npsPromoters: e.npsPromoterCount ?? null,
    npsDetractors: e.npsDetractorCount ?? null,
    npsReturnRate: pct(e.npsReturnRate),
    ranks: e.metricRanks || {},
  }
}

// Average job value, or null when there are no jobs or no revenue data.
export const perJob = (rev, jobs) => (rev == null || !jobs ? null : rev / jobs)

// Short coaching line for someone under the res AJS standard.
// One-job targets above 3x the standard aren't useful, so show the gap instead.
export function ajsGapText(row) {
  if (!row || row.resJobs === 0 || row.aboveStandard || row.resAjs == null) return ''
  const gap = Math.ceil(RES_AJS_STANDARD - row.resAjs)
  if (row.nextJobNeeded != null && row.nextJobNeeded <= RES_AJS_STANDARD * 3) {
    return `$${gap} under · next job $${row.nextJobNeeded.toLocaleString()}+ gets back to $${RES_AJS_STANDARD}`
  }
  return `$${gap} under $${RES_AJS_STANDARD} per job`
}
