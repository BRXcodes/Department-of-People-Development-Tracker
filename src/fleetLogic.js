// Pure fleet logic. No React, no network.

// What can be wrong with a truck. Built from the real issue history.
// `priority` is the default when someone reports it; it can be raised with "Can't drive it".
export const CATEGORIES = [
  { key: 'tarp',       label: 'Tarp',               priority: 'medium', icon: 'tarp' },
  { key: 'windshield', label: 'Windshield',         priority: 'high',   icon: 'glass' },
  { key: 'brakes',     label: 'Brakes',             priority: 'urgent', icon: 'brake' },
  { key: 'engine',     label: 'Engine / Transmission', priority: 'high', icon: 'engine' },
  { key: 'tires',      label: 'Tires',              priority: 'high',   icon: 'tire' },
  { key: 'lights',     label: 'Lights',             priority: 'medium', icon: 'light' },
  { key: 'tags',       label: 'Tags / Registration', priority: 'high',  icon: 'doc' },
  { key: 'ac',         label: 'AC',                 priority: 'medium', icon: 'snow' },
  { key: 'body',       label: 'Body / Ladder / Doors', priority: 'medium', icon: 'body' },
  { key: 'stickers',   label: 'Stickers / Numbers', priority: 'low',    icon: 'tag' },
  { key: 'other',      label: 'Something else',     priority: 'medium', icon: 'dots' },
]
export const CATEGORY = Object.fromEntries(CATEGORIES.map(c => [c.key, c]))

export const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 }
export const PRIORITY_LABEL = { urgent: 'Urgent', high: 'High', medium: 'Medium', low: 'Low' }

// Old issues have no category. Guess one from the title and notes.
const RULES = [
  ['tarp', /\btarp/],
  ['windshield', /windshield|windsheild|\bglass\b|\bwindow/],
  // Checked before brakes so "brake light" lands here.
  ['lights', /light|headlamp|blinker|turn signal|fuse/],
  ['brakes', /brake|\bbreak(s|ing)?\b/],
  ['tags', /\btags?\b|plates?\b|registration|emission|\bvin\b|inspection|title\b/],
  ['tires', /\btires?\b|\btyres?\b|flat tire/],
  ['engine', /engine|transmiss|transmision|shift|misfire|accelerat|exhaust|\boil\b|coolant|overheat|stall|starter|start(ing)?\b|turn on|fuel|gas\b|gas cap|wobble|steer|driving|charge port|truck is down|battery\b(?! cover)/],
  ['ac', /\ba\/?c\b|air ?con|heater|\bheat\b/],
  ['stickers', /sticker|decal|\bnumbers?\b/],
  ['body', /ladder|panel|bumper|door|latch|cover|mirror|body|dent|lock|camera|mobile ?eye|beep|seat|sway bar|step/],
]
export function inferCategory(task) {
  if (task.category && CATEGORY[task.category]) return task.category
  // Title decides first; notes only if the title says nothing useful.
  // (Notes often mention a dash light, which would misfile "misfire" as Lights.)
  for (const text of [task.name, task.description]) {
    const t = String(text || '').toLowerCase()
    for (const [key, re] of RULES) if (re.test(t)) return key
  }
  return 'other'
}

export function truckNumber(name) {
  const m = String(name).match(/\d+/)
  return m ? Number(m[0]) : Infinity
}

export function daysOpen(task, now = Date.now()) {
  const t = Date.parse(task.reported_at || '')
  return isNaN(t) ? null : Math.floor((now - t) / 86400000)
}

export const STALE_DAYS = 30

// Status of one truck from its open issues.
export function truckStatus(openIssues, now = Date.now()) {
  if (openIssues.length === 0) return { level: 'ok', worst: null, down: false }
  const worst = openIssues.reduce((w, t) => {
    const p = effectivePriority(t, now).priority
    return (PRIORITY_RANK[p] ?? 2) < (PRIORITY_RANK[w] ?? 2) ? p : w
  }, 'low')
  const down = openIssues.some(t => t.down)
  return { level: down || worst === 'urgent' ? 'urgent' : 'attention', worst, down }
}

// Repeat reports and age raise a priority one step on read. Never to urgent, never stored.
export const REPEAT_REPORTS = 3
export const OLD_ISSUE_DAYS = 14
const RAISE = { low: 'medium', medium: 'high' }
export function effectivePriority(issue, now = Date.now()) {
  const base = PRIORITY_RANK[issue.priority] != null ? issue.priority : 'medium'
  const next = RAISE[base]
  if (!next) return { priority: base, reason: null }
  if ((issue.report_count || 1) >= REPEAT_REPORTS) return { priority: next, reason: `Reported ${issue.report_count}×` }
  const d = daysOpen(issue, now)
  if (d != null && d >= OLD_ISSUE_DAYS) return { priority: next, reason: `Open ${OLD_ISSUE_DAYS}+ days` }
  return { priority: base, reason: null }
}
export function sortIssues(issues, now = Date.now()) {
  return [...issues].sort((a, b) =>
    (b.down ? 1 : 0) - (a.down ? 1 : 0) ||
    (PRIORITY_RANK[effectivePriority(a, now).priority] ?? 2) - (PRIORITY_RANK[effectivePriority(b, now).priority] ?? 2) ||
    (daysOpen(b, now) ?? -1) - (daysOpen(a, now) ?? -1) ||
    String(a.name).localeCompare(String(b.name))
  )
}

// trucks: [{id,name}], tasks: [{memberId, resolved_at, priority, ...}]
export function buildFleet(trucks, tasks, now = Date.now()) {
  const rows = trucks.map(truck => {
    const mine = tasks.filter(t => t.memberId === truck.id)
    const open = sortIssues(mine.filter(t => !t.resolved_at), now)
    const fixed = mine.filter(t => t.resolved_at).sort((a, b) => String(b.resolved_at).localeCompare(String(a.resolved_at)))
    return { truck, open, fixed, status: truckStatus(open, now), num: truckNumber(truck.name) }
  })
  const levelRank = { urgent: 0, attention: 1, ok: 2 }
  rows.sort((a, b) =>
    (b.status.down ? 1 : 0) - (a.status.down ? 1 : 0) || // can't-drive trucks always first
    levelRank[a.status.level] - levelRank[b.status.level] ||
    (PRIORITY_RANK[a.status.worst] ?? 9) - (PRIORITY_RANK[b.status.worst] ?? 9) ||
    b.open.length - a.open.length ||
    a.num - b.num
  )
  return rows
}

// Open issue on this truck in the same category, if any.
export function findDuplicate(truckId, categoryKey, tasks) {
  if (categoryKey === 'other') return null
  return tasks.find(t => t.memberId === truckId && !t.resolved_at && inferCategory(t) === categoryKey) || null
}

export function summarize(fleet) {
  const s = { urgent: 0, attention: 0, ok: 0, down: 0, open: 0 }
  for (const r of fleet) {
    s[r.status.level]++
    if (r.status.down) s.down++
    s.open += r.open.length
  }
  return s
}

export function ageLabel(days) {
  if (days == null) return ''
  if (days === 0) return 'today'
  if (days === 1) return '1 day'
  return `${days} days`
}

// ---------- live sync ----------
// Merge freshly fetched truck rows (raw DB rows) into the app's task list.
// Only rows of `truckIds` are touched. Rows just inserted here and not yet visible remotely stay for 60 s.
export const RECENT_MS = 60000
export function mergeTasks(prev, fresh, truckIds, now = Date.now()) {
  const scope = new Set(truckIds)
  const freshRows = fresh.filter(r => scope.has(r.member_id))
  const freshById = new Map(freshRows.map(r => [r.id, r]))
  const result = []
  for (const t of prev) {
    if (!scope.has(t.memberId)) { result.push(t); continue }
    const r = freshById.get(t.id)
    if (r) { result.push({ ...t, ...r, memberId: r.member_id, completions: t.completions || {} }); freshById.delete(t.id); continue }
    const at = Date.parse(t.reported_at || '')
    if (!isNaN(at) && now - at < RECENT_MS) result.push(t) // just inserted here
  }
  for (const r of freshById.values()) result.push({ ...r, memberId: r.member_id, completions: {} })
  return result
}
// ---------- repair history ----------
export const FIX_WINDOW_DAYS = 90
// fixed: resolved issues of one truck (or the whole fleet).
export function fixStats(fixed, now = Date.now()) {
  const cutoff = now - FIX_WINDOW_DAYS * 86400000
  const recent = fixed.filter(t => { const r = Date.parse(t.resolved_at || ''); return !isNaN(r) && r >= cutoff })
  const spans = recent.map(t => {
    const a = Date.parse(t.reported_at || ''), b = Date.parse(t.resolved_at)
    return isNaN(a) ? null : Math.max(0, (b - a) / 86400000)
  }).filter(x => x != null)
  const avgDays = spans.length ? Math.round(spans.reduce((x, y) => x + y, 0) / spans.length) : null
  const counts = {}
  for (const t of recent) { const c = inferCategory(t); counts[c] = (counts[c] || 0) + 1 }
  const repeats = Object.keys(counts).filter(c => counts[c] >= 2 && c !== 'other')
  return { count: recent.length, avgDays, repeats }
}
// Fix with an optional note and cost; used when the DB has no resolution columns.
export function fixedNoteText(note, cost) {
  const n = String(note || '').trim()
  const c = cost === '' || cost == null || isNaN(Number(cost)) ? null : Number(cost)
  if (!n && c == null) return ''
  return `Fixed: ${n}${n && c != null ? ', ' : ''}${c != null ? `$${c}` : ''}`
}
// Remove the fallback "Fixed: ..." lines when an issue is reopened.
export function stripFixedLines(desc) {
  return String(desc || '').split('\n').filter(l => !/^Fixed:/.test(l)).join('\n')
}
export function parseCost(text) {
  const t = String(text ?? '').replace(/[$,\s]/g, '')
  if (t === '') return null
  const n = Number(t)
  return isNaN(n) || n < 0 ? NaN : Math.round(n * 100) / 100
}
// ---------- digest ----------
export function fleetDigest(fleet, now = Date.now()) {
  const down = fleet.filter(r => r.status.down).map(r => r.truck.name)
  const all = fleet.flatMap(r => r.open.map(i => ({ truck: r.truck.name, issue: i, days: daysOpen(i, now) })))
  const oldest = all.filter(x => x.days != null).sort((a, b) => b.days - a.days).slice(0, 3)
    .map(x => ({ truck: x.truck, name: x.issue.name, days: x.days }))
  const repeat = all.filter(x => effectivePriority(x.issue, now).reason?.startsWith('Reported')).map(x => ({ truck: x.truck, name: x.issue.name }))
  const num = n => String(n).replace(/^truck\s*/i, '')
  const parts = []
  if (down.length) parts.push(`${down.length} truck${down.length === 1 ? '' : 's'} can't drive (${down.map(num).join(', ')})`)
  if (oldest[0]) parts.push(`Oldest open: ${oldest[0].truck} ${oldest[0].name}, ${oldest[0].days} days`)
  return { down, open: all.length, oldest, repeat, line: parts.length ? `Fleet: ${parts.join('. ')}.` : '' }
}
// ---------- morning check ----------
// eod: { [truckId]: latest report }, status: { [truckId]: currentStatus(...) } optional.
const LOW_GAS = new Set(['1/4', '1/2'])
export function morningCheck(trucks, tasks, eod = {}, now = Date.now(), statusByTruck = {}) {
  const fleet = buildFleet(trucks, tasks, now)
  const down = [], urgent = [], loaded = [], lowGas = [], stale = []
  for (const r of fleet) {
    const t = r.truck
    if (r.status.down) {
      down.push({ truck: t, issues: r.open.filter(i => i.down).map(i => i.name) })
      continue // a down truck is listed once only
    }
    if (r.status.level === 'urgent') urgent.push({ truck: t, issues: r.open.filter(i => effectivePriority(i, now).priority === 'urgent').map(i => i.name) })
    if (r.open.some(i => (daysOpen(i, now) ?? 0) >= STALE_DAYS)) stale.push({ truck: t })
    const rep = eod[t.id]
    const fresh = rep && now - Date.parse(rep.submitted_at) <= 24 * 3600000
    const st = statusByTruck[t.id]
    const load = st?.load ?? (fresh ? rep.load : null)
    if (load === 'partial' || load === 'full') loaded.push({ truck: t, load })
    if (fresh && LOW_GAS.has(rep.gas)) lowGas.push({ truck: t, gas: rep.gas })
  }
  const clear = !down.length && !urgent.length && !loaded.length && !lowGas.length && !stale.length
  return { down, urgent, loaded, lowGas, stale, clear }
}

// True only when the database says the column/table is missing. Network and server errors return false so they are never cached as "missing".
export const columnMissing = error => !!error && (error.code === '42703' || /column|schema cache|does not exist/i.test(error.message || '') && !/fetch|network|timeout/i.test(error.message || ''))
