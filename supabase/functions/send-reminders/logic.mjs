// Pure parts of the reminder function (time, who gets what, which endpoints are allowed). Runs in Deno and Node.
export const TZ = 'America/Denver'
export const SLOTS = ['06:00', '12:00', '18:00']
export const SLOT_WINDOW_MIN = 5
// Push services we are willing to POST to. Anything else (a stored URL like http://169.254.169.254/) is skipped.
export const PUSH_HOST_SUFFIXES = ['fcm.googleapis.com', 'android.googleapis.com', 'push.apple.com', 'push.services.mozilla.com', 'notify.windows.com']
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
// Salt Lake local time for an instant: { day: 'YYYY-MM-DD', hour, minute, hhmm }.
export function denverNow(date = new Date()) {
  const p = Object.fromEntries(fmt.formatToParts(date).map(x => [x.type, x.value]))
  const hour = Number(p.hour) % 24, minute = Number(p.minute)
  return { day: `${p.year}-${p.month}-${p.day}`, hour, minute, hhmm: `${String(hour).padStart(2, '0')}:${p.minute}` }
}
// The slot (e.g. '06:00') this moment belongs to: from the slot time up to, not including, SLOT_WINDOW_MIN later.
export function activeSlot(now, slots = SLOTS, windowMin = SLOT_WINDOW_MIN) {
  const mins = now.hour * 60 + now.minute
  return slots.find(s => { const [h, m] = s.split(':').map(Number); const d = mins - (h * 60 + m); return d >= 0 && d < windowMin }) || null
}
export function isAllowedPushEndpoint(endpoint) {
  let u
  try { u = new URL(String(endpoint)) } catch { return false }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return false
  const host = u.hostname.toLowerCase()
  return PUSH_HOST_SUFFIXES.some(s => host === s || host.endsWith('.' + s))
}
// Constant-time compare for the caller secret. An empty or missing secret never matches.
export function secretMatches(given, expected) {
  if (!expected || typeof given !== 'string' || !given) return false
  const a = new TextEncoder().encode(given), b = new TextEncoder().encode(expected)
  let diff = a.length ^ b.length
  const n = Math.max(a.length, b.length)
  for (let i = 0; i < n; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0)
  return diff === 0
}
const norm = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ')
const first = s => norm(s).split(' ')[0]
// Board member (often first name only) -> Attendance id. Same rule as the app's linkTaskMembers.
export function personOfBoardMember(member, attMembers) {
  const n = norm(member.name)
  const exact = attMembers.filter(a => norm(a.name) === n)
  if (exact.length === 1) return exact[0].id
  if (n && !n.includes(' ')) {
    const byFirst = attMembers.filter(a => first(a.name) === n)
    if (byFirst.length === 1) return byFirst[0].id
  }
  return null
}
const clip = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s))
// The notification text for one person's tasks today.
export function reminderPayload(tasks) {
  if (tasks.length === 1) {
    const t = tasks[0]
    const line = String(t.description || '').split('\n').map(l => l.trim()).find(Boolean)
    return { title: clip(`Today: ${t.name}`, 80), body: clip(line || 'Tap to open your tasks.', 140), url: '/' }
  }
  return { title: `You have ${tasks.length} tasks today`, body: clip(tasks.slice(0, 3).map(t => t.name).join(', '), 140), url: '/' }
}
// Which push goes to which subscription.
// tasks: tasks due today in this slot (days has today); done: Set of task ids already checked off today.
// boardMembers: [{id,name}], attMembers: [{id,name}], subs: [{id, member_id, att_id, subscription}].
// Returns { sends: [{ sub, payload }], unmatched: n } — one entry per device.
export function planReminders({ tasks, done = new Set(), boardMembers, attMembers, subs }) {
  const personOfMember = new Map(boardMembers.map(m => [m.id, personOfBoardMember(m, attMembers)]))
  const open = tasks.filter(t => !done.has(t.id))
  const sends = []
  let unmatched = 0
  for (const sub of subs) {
    let attId = sub.att_id || null
    if (!attId) attId = personOfMember.get(sub.member_id) || null
    const mine = open.filter(t => (attId && personOfMember.get(t.member_id) === attId) || t.member_id === sub.member_id)
    if (!mine.length) { unmatched++; continue }
    sends.push({ sub, payload: reminderPayload(mine) })
  }
  return { sends, unmatched }
}
