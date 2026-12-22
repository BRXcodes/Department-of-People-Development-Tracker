// Pure logic shared by HQ, Profile and Insights. No React, no network.
// Point rules (types, thresholds, attPoints, clip helpers) live in dayOpsRules.js: one place for every page.
import { denverWall } from './dates.js'
import { ATT_TYPES, CLIP_TYPES, ATT_YELLOW, ATT_RED, CLIP_LIMIT, attPoints, clipCounts, clipMax, attColor, clipColor, matchSafetyMember } from './dayOpsRules.js'
export { ATT_TYPES, CLIP_TYPES, ATT_YELLOW, ATT_RED, CLIP_LIMIT, attPoints, clipCounts, clipMax, attColor, clipColor, matchSafetyMember }

// ---------- dates (all local, date-only strings 'YYYY-MM-DD') ----------
export function parseDay(str) {
  const [y, m, d] = String(str).slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d)
}
export function todayStart() {
  const n = denverWall() // Salt Lake calendar day, whatever zone the device is in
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
  // Future-dated rows (a typo) are ignored so they can't show "Incident today".
  const past = incs.map(i => daysSince(i.date)).filter(d => d >= 0)
  if (!past.length) return Infinity
  return Math.min(...past)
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
// Repeat issues: real patterns, not one extra bad day. Each day counts once, so an incident
// logged twice by mistake can't make a pattern on its own. Flags (60-day window unless noted):
//   same type on 3+ different days        "Late on 3 different days in 60 days"
//   3+ incident days on the same weekday   "3 Monday incidents in 60 days"
//   3+ incident days within 14 days        "3 incidents in the last 14 days"
//   3+ incident days this month and at least double last month
export const PATTERN_MIN = 3
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export function detectPatterns(attIncs, windowDays = 60) {
  const flags = []
  const days = list => new Set(list.map(i => String(i.date).slice(0, 10)))
  const recent = attIncs.filter(i => daysSince(i.date) <= windowDays)
  for (const [type, t] of Object.entries(ATT_TYPES)) {
    const n = days(recent.filter(i => i.type === type)).size
    if (n >= PATTERN_MIN) flags.push(`${t.label} on ${n} different days in ${windowDays} days`)
  }
  const recentDays = [...days(recent)]
  for (let dow = 0; dow < 7; dow++) {
    const n = recentDays.filter(d => parseDay(d).getDay() === dow).length
    if (n >= PATTERN_MIN) flags.push(`${n} ${WEEKDAYS[dow]} incidents in ${windowDays} days`)
  }
  const last14 = days(attIncs.filter(i => daysSince(i.date) <= 14)).size
  if (last14 >= PATTERN_MIN) flags.push(`${last14} incidents in the last 14 days`)
  const now = todayStart()
  const thisKey = toDayStr(new Date(now.getFullYear(), now.getMonth(), 1)).slice(0, 7)
  const lastKey = toDayStr(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0, 7)
  const thisMonth = days(attIncs.filter(i => String(i.date).slice(0, 7) === thisKey)).size
  const lastMonth = days(attIncs.filter(i => String(i.date).slice(0, 7) === lastKey)).size
  if (thisMonth >= PATTERN_MIN && lastMonth > 0 && thisMonth >= lastMonth * 2) {
    flags.push(`Getting worse: ${thisMonth} incident days this month vs ${lastMonth} last month`)
  }
  return flags
}

// ---------- chart buckets ----------
export function monthlyBuckets(incs, n = 6) {
  const now = todayStart()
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

export function initials(name) {
  return name.split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase()
}

// Task progress for the current week, counting only days that have happened (today included).
// Returns { tasksThisWeek, dueSoFar, done, missed, pct } where pct is null when nothing was due yet.
export function weekProgress(tasks, today = todayStart()) {
  const { start, end } = weekBounds(today)
  const todayStr = toDayStr(today)
  const dated = d => /^\d{4}-\d{2}-\d{2}$/.test(d)
  let tasksThisWeek = 0, dueSoFar = 0, done = 0, missed = 0
  for (const t of tasks || []) {
    const days = (t.days || []).filter(dated).filter(d => d >= start && d <= end)
    if (days.length) tasksThisWeek++
    for (const d of days) {
      if (d > todayStr) continue
      dueSoFar++
      const st = t.completions?.[d]
      if (st === 'done') done++
      else if (st === 'missed') missed++
    }
  }
  return { tasksThisWeek, dueSoFar, done, missed, pct: dueSoFar ? Math.round((done / dueSoFar) * 100) : null }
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
  // Ops adds "ttm", "TTM2" or a plain number when someone has a second row: "Silva1", "Case2".
  const l = String(last).replace(/(ttm)?\d*$/i, '').trim()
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
    ids: e.mergedIds || (e.serviceResourceId ? [e.serviceResourceId] : []),
    name: cleanLeaderName(e.firstName, e.lastName),
    title: e.title || '',
    role: e.roleCode || null, // CEL crew, CSL crew lead, SSL senior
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
// What it takes to bring res AJS up to the standard with k more residential jobs, each at least `each`.
// k jobs of X: (ajs*n + k*X) / (n+k) >= 494  ->  X = 494 + (494 - ajs) * n / k.
export function jobsToStandard(row, k = 1) {
  if (!row || !row.resJobs || row.resAjs == null || row.resAjs >= RES_AJS_STANDARD) return null
  const short = (RES_AJS_STANDARD - row.resAjs) * row.resJobs // dollars below the standard so far
  return { jobs: k, each: Math.ceil(RES_AJS_STANDARD + short / k) }
}
// Two ways to get there: one big job, or 5 solid ones.
export function ajsGapText(row) {
  const one = jobsToStandard(row, 1), five = jobsToStandard(row, 5)
  if (!one) return ''
  return `1 job of $${one.each.toLocaleString()} or 5 jobs of $${five.each.toLocaleString()}`
}

// ---------- clipboard price points (residential) ----------
// A job goes in the highest price point at or below its clipboard price: $728 -> $718 (7/8).
export const PRICE_POINTS = [
  { min: 158, label: 'Min', price: '$158' },
  { min: 258, label: '1/8', price: '$258' },
  { min: 318, label: '1/6', price: '$318' },
  { min: 378, label: '1/4', price: '$378' },
  { min: 428, label: '1/3', price: '$428' },
  { min: 468, label: '3/8', price: '$468' },
  { min: 498, label: '1/2', price: '$498' },
  { min: 558, label: '5/8', price: '$558' },
  { min: 608, label: '2/3', price: '$608' },
  { min: 648, label: '3/4', price: '$648' },
  { min: 688, label: '5/6', price: '$688' },
  { min: 718, label: '7/8', price: '$718' },
  { min: 748, label: 'Full', price: '$748' },
  { min: 824, label: 'TP', price: '$824+' }, // Truck Plus: anything above $823
]
export const UNDER_MIN = { min: 0, label: '<Min', price: 'Under $158' }

export function priceBucketIndex(price) {
  if (typeof price !== 'number' || isNaN(price)) return null
  if (price < PRICE_POINTS[0].min) return -1 // under the minimum charge
  let i = 0
  while (i + 1 < PRICE_POINTS.length && price >= PRICE_POINTS[i + 1].min) i++
  return i
}

// Color bands for job prices (by the actual price, not the price point).
export const PRICE_BANDS = [
  { key: 'red', below: 319, label: 'Under $319' },
  { key: 'purple', below: 494, label: '$319 to $493' },
  { key: 'blue', below: 824, label: '$494 to $823' },
  { key: 'green', below: Infinity, label: '$824+ (TP)' },
]
export const priceBand = p => PRICE_BANDS.find(b => p < b.below).key

// prices -> [{ ...bucket, count, bands: { red, purple, blue, green } }] with "Under $158" first.
// A price point can hold more than one color: 1/6 starts at $318 (red) but $319+ is purple.
export function priceDistribution(prices) {
  const out = [UNDER_MIN, ...PRICE_POINTS].map(b => ({ ...b, count: 0, bands: { red: 0, purple: 0, blue: 0, green: 0 } }))
  for (const p of prices) {
    const i = priceBucketIndex(p)
    if (i === null) continue
    out[i + 1].count++
    out[i + 1].bands[priceBand(p)]++
  }
  return out
}

// ---------- per-person prices from synced routes (route_days rows) ----------
export const isResidentialJob = j => /resi/i.test(`${j?.t ?? ''} ${j?.rt ?? ''}`)
// Ops status strings seen in synced data: 'Completed', 'completed', 'cannot_complete', 'scheduled'.
// "cannot_complete" and "Incomplete" contain the word "complete" but are NOT sold jobs (same words as extension/stops.js NOT_DONE).
const NOT_COMPLETED = /incomplete|not.?complete|cannot|cancel|no.?show/i
export const isCompletedJob = j => { const s = String(j?.s ?? ''); return /complete/i.test(s) && !NOT_COMPLETED.test(s) }
const nameKey = n => String(n).toLowerCase().replace(/\s+/g, ' ').trim()

// Ops records two kinds of discount on a job:
//   ttmDiscount   = given by the truck team member (a negotiation): counts against the crew
//   promoDiscount = coupons, Costco and promo codes: not the crew's doing
// Fields (extension 1.4+): p = clipboard price, st = subtotal (after all discounts), m = money fields.
// Returns { list, paid, crewOff, promoOff, crewPrice, known }:
//   crewPrice = list - crewOff (what the bars show), paid = what the customer was charged.
// known = false when the sync didn't include discount data.
const CREW_DISCOUNT = /^ttm/i
const ANY_DISCOUNT = /discount/i
export function jobPrice(j) {
  const list = j.p
  const m = j.m || {}
  if (j.m === undefined) return { list, paid: list, crewOff: 0, promoOff: 0, crewPrice: list, known: false }
  let crewOff = 0, promoOff = 0
  for (const [k, v] of Object.entries(m)) {
    if (!ANY_DISCOUNT.test(k) || /_count$|percent|pct|rate/i.test(k) || !(v > 0)) continue
    if (CREW_DISCOUNT.test(k)) crewOff += v
    else promoOff += v
  }
  // The subtotal is the final word on what was charged; discount fields only split it.
  const paid = typeof j.st === 'number' && j.st <= list ? j.st : Math.max(0, list - crewOff - promoOff)
  const total = list - paid
  if (crewOff + promoOff > total + 0.01) { const f = total / (crewOff + promoOff); crewOff *= f; promoOff *= f }
  if (crewOff + promoOff < total - 0.01) promoOff += total - crewOff - promoOff // unlabeled difference: not the crew's
  const r = x => Math.round(x * 100) / 100
  return { list, paid: r(paid), crewOff: r(crewOff), promoOff: r(promoOff), crewPrice: r(list - crewOff), known: true }
}

// days: [{ day, jobs }] -> { byName: Map(clean name -> jobs), byId: Map(crew id -> jobs), types: Set }
// Each job is { list, paid, off, known, day }. Residential, completed jobs only.
// Each crew member on the route gets credit for the job.
export function routePriceIndex(days) {
  const byName = new Map(), byId = new Map(), types = new Set()
  const add = (map, k, v) => { if (!map.has(k)) map.set(k, []); map.get(k).push(v) }
  for (const d of days || []) {
    for (const j of Array.isArray(d?.jobs) ? d.jobs : []) {
      if (j.t || j.rt) types.add(String(j.t || j.rt))
      if (!isCompletedJob(j) || !isResidentialJob(j) || typeof j.p !== 'number') continue
      const job = { ...jobPrice(j), day: d.day }
      for (const m of j.c || []) {
        const [first, ...rest] = String(m.n || '').split(' ')
        add(byName, nameKey(cleanLeaderName(first, rest.join(' '))), job)
        if (m.id) add(byId, m.id, job)
      }
    }
  }
  return { byName, byId, types }
}

// Discount summary for one person's jobs, crew (negotiated) and promo separately.
export function discountSummary(jobs) {
  const known = jobs.filter(j => j.known)
  const part = key => {
    const cut = known.filter(j => j[key] > 0.5).sort((a, b) => b[key] - a[key])
    return { count: cut.length, total: cut.reduce((s, j) => s + j[key], 0), biggest: cut.slice(0, 3) }
  }
  return { known: known.length > 0, crew: part('crewOff'), promo: part('promoOff') }
}

// Prices for one leaderboard row: same crew id, else same cleaned name,
// else same first name + first 3 letters of the last name (only if that's unique).
export function pricesForRow(index, row) {
  if (!index || !row) return []
  // A merged person ("Silva1" + "Silva2") has several ops ids: union the jobs of all of them plus the exact name match.
  // The same job object is shared by every crew member on it, so a Set removes repeats.
  const found = new Set()
  for (const id of new Set([row.key, ...(row.ids || [])])) if (id && index.byId.has(id)) index.byId.get(id).forEach(j => found.add(j))
  const k = nameKey(row.name)
  if (index.byName.has(k)) index.byName.get(k).forEach(j => found.add(j))
  if (found.size) return [...found]
  const [first, ...rest] = k.split(' ')
  const pre = rest.join(' ').slice(0, 3)
  if (!pre) return []
  const hits = [...index.byName.keys()].filter(n => { const [f, ...r] = n.split(' '); return f === first && r.join(' ').startsWith(pre) })
  return hits.length === 1 ? index.byName.get(hits[0]) : []
}

// Days that count toward a leaderboard snapshot: its month, up to its as-of date.
export function daysInPeriod(days, periodDate) {
  if (!periodDate) return []
  const month = periodDate.slice(0, 7)
  return (days || []).filter(d => d.day?.slice(0, 7) === month && d.day <= periodDate)
}

// ---------- one row per person ----------
// Ops can list one person more than once ("Stormy Silva1" and "Stormy Silva2", or a "ttm" row).
// Combine rows with the same cleaned name into one entry with summed counts, then rank again.
const COUNT_METRICS = {
  // metric -> denominator to use when ops' percentage is 0 (so the base can't be worked out)
  truckPlus: e => e.residentialJobCount || 0,
  oneSixthOrLess: e => e.residentialJobCount || 0,
  googleReviews: e => e.residentialJobCount || 0,
  npsReturnRate: e => e.residentialJobCount || 0,
  onsiteCancellations: e => (e.jobCount || 0) + (e.onsiteCancellations?.count || 0),
}
const RANKED = ['resAjs', 'nps', 'truckPlus', 'googleReviews', 'npsReturnRate', 'oneSixthOrLess', 'onsiteCancellations']
const metricValue = (e, m) => (m === 'resAjs' || m === 'nps' ? (typeof e[m] === 'number' ? e[m] : null) : (typeof e[m]?.percentage === 'number' ? e[m].percentage : null))

function combine(rows) {
  if (rows.length === 1) return rows[0]
  const main = [...rows].sort((a, b) => (b.jobCount || 0) - (a.jobCount || 0))[0]
  const sum = f => rows.reduce((t, e) => t + (f(e) || 0), 0)
  const has = k => rows.some(e => typeof e[k] === 'number')
  const out = { ...main, mergedFrom: rows.map(e => `${e.firstName} ${e.lastName}`.trim()), mergedIds: rows.map(e => e.serviceResourceId).filter(Boolean) }
  out.jobCount = sum(e => e.jobCount)
  out.residentialJobCount = sum(e => e.residentialJobCount)
  for (const k of ['revenue', 'residentialRevenue']) out[k] = has(k) ? sum(e => e[k]) : undefined
  const wavg = (val, weight) => {
    const w = rows.reduce((t, e) => t + (val(e) != null ? weight(e) || 0 : 0), 0)
    return w ? rows.reduce((t, e) => t + (val(e) != null ? val(e) * (weight(e) || 0) : 0), 0) / w : null
  }
  out.resAjs = typeof out.residentialRevenue === 'number' && out.residentialJobCount
    ? out.residentialRevenue / out.residentialJobCount
    : wavg(e => (typeof e.resAjs === 'number' ? e.resAjs : null), e => e.residentialJobCount)
  for (const [m, fallback] of Object.entries(COUNT_METRICS)) {
    let count = 0, base = 0
    for (const e of rows) {
      const c = e[m]?.count || 0, pc = e[m]?.percentage
      count += c
      base += pc > 0 ? Math.round(c / pc) : fallback(e)
    }
    out[m] = { count, percentage: base ? count / base : 0 }
  }
  out.npsResponseCount = sum(e => e.npsResponseCount)
  out.npsPromoterCount = has('npsPromoterCount') ? sum(e => e.npsPromoterCount) : main.npsPromoterCount
  out.npsDetractorCount = has('npsDetractorCount') ? sum(e => e.npsDetractorCount) : main.npsDetractorCount
  out.nps = wavg(e => (typeof e.nps === 'number' ? e.nps : null), e => e.npsResponseCount || 0) ?? (typeof main.nps === 'number' ? main.nps : null)
  out.revenuePerHour = wavg(e => (typeof e.revenuePerHour === 'number' ? e.revenuePerHour : null), e => e.jobCount)
  return out
}

// Ranks the same way ops does: each metric's direction (higher or lower is better) is read from
// ops' own ranks on the original rows, so this follows ops even if its rules change.
function directions(entries) {
  const dir = {}
  for (const m of RANKED) {
    const pts = entries.map(e => [metricValue(e, m), e.metricRanks?.[m]]).filter(([v, r]) => v != null && r != null)
    let best = null, worst = null
    for (const pt of pts) { if (!best || pt[1] < best[1]) best = pt; if (!worst || pt[1] > worst[1]) worst = pt }
    dir[m] = best && worst && best[0] < worst[0] ? 1 : -1 // 1 = lower is better
  }
  return dir
}
function rankBy(list, value, dir) {
  const vals = list.map(value)
  return vals.map(v => (v == null ? null : 1 + vals.filter(o => o != null && (dir === 1 ? o < v : o > v)).length))
}

export function mergeLeaderEntries(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return []
  const groups = new Map()
  for (const e of entries) {
    const k = cleanLeaderName(e.firstName, e.lastName).toLowerCase().replace(/\s+/g, ' ')
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(e)
  }
  if (groups.size === entries.length) return entries // nobody has two rows
  const merged = [...groups.values()].map(combine)
  const dir = directions(entries)
  const ranks = Object.fromEntries(RANKED.map(m => [m, rankBy(merged, e => metricValue(e, m), dir[m])]))
  // Overall rank: ops ranks by res AJS; people with no residential jobs go last.
  const overall = rankBy(merged, e => (e.residentialJobCount ? metricValue(e, 'resAjs') : null), dir.resAjs)
  const lastPlace = Math.max(0, ...overall.filter(Boolean)) + 1
  return merged.map((e, i) => ({
    ...e,
    rank: overall[i] ?? lastPlace,
    metricRanks: Object.fromEntries(RANKED.filter(m => ranks[m][i] != null).map(m => [m, ranks[m][i]])),
  }))
}

// Leaderboard rank groups from the ops roleCode. Promotions/demotions change roleCode, so this follows ops.
export const ROLE_GROUPS = [
  { key: 'CEL', label: 'Crew' },
  { key: 'CSL', label: 'Crew Lead' },
  { key: 'SSL', label: 'Senior' },
]
export const roleLabel = code => (ROLE_GROUPS.find(g => g.key === code)?.label || null)
