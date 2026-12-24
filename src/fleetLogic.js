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
export function truckStatus(openIssues) {
  if (openIssues.length === 0) return { level: 'ok', worst: null, down: false }
  const worst = openIssues.reduce((w, t) => (PRIORITY_RANK[t.priority] ?? 2) < (PRIORITY_RANK[w] ?? 2) ? t.priority : w, 'low')
  const down = openIssues.some(t => t.down)
  return { level: down || worst === 'urgent' ? 'urgent' : 'attention', worst, down }
}

export function sortIssues(issues) {
  return [...issues].sort((a, b) =>
    (b.down ? 1 : 0) - (a.down ? 1 : 0) ||
    (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2) ||
    (daysOpen(b) ?? -1) - (daysOpen(a) ?? -1) ||
    String(a.name).localeCompare(String(b.name))
  )
}

// trucks: [{id,name}], tasks: [{memberId, resolved_at, priority, ...}]
export function buildFleet(trucks, tasks) {
  const rows = trucks.map(truck => {
    const mine = tasks.filter(t => t.memberId === truck.id)
    const open = sortIssues(mine.filter(t => !t.resolved_at))
    const fixed = mine.filter(t => t.resolved_at).sort((a, b) => String(b.resolved_at).localeCompare(String(a.resolved_at)))
    return { truck, open, fixed, status: truckStatus(open), num: truckNumber(truck.name) }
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
// True only when the database says the column/table is missing. Network and server errors return false so they are never cached as "missing".
export const columnMissing = error => !!error && (error.code === '42703' || /column|schema cache|does not exist/i.test(error.message || '') && !/fetch|network|timeout/i.test(error.message || ''))
