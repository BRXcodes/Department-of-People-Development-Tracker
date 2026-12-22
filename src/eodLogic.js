// Pure End-of-Day logic. No React, no network.

export const LOADS = [
  { key: 'mt', label: 'MT', hint: 'Empty' },
  { key: 'partial', label: 'Partial', hint: 'Room left' },
  { key: 'full', label: 'Full', hint: 'Ready to dump' },
]
export const DUMPS = [
  { key: 'republic', label: 'Republic', hint: 'Mattresses, tires, paint OK' },
  { key: 'ortiz', label: 'Ortiz Metal', hint: 'Standard metal' },
  { key: 'metal', label: 'Nelson Metal', hint: 'Freon / fridges' }, // key stays 'metal' so older check-ins keep their meaning
  { key: 'transfer', label: 'Transfer', hint: 'Transfer station' },
]
export const GAS = [
  { key: '1/4', label: '1/4' },
  { key: '1/2', label: '1/2' },
  { key: '3/4', label: '3/4' },
  { key: 'full', label: 'Full' },
]
export const LOW_GAS = new Set(['1/4', '1/2'])
// One-tap reasons for the "why isn't it gassed" box. The text box stays editable.
export const GAS_REASONS = ['Station closed', 'Out of time', 'Card problem', 'Will fuel in morning']

export const PHOTO_SLOTS = [
  { key: 'bed', label: 'Truck bed', hint: 'Shows MT or the load' },
  { key: 'cab', label: 'Cab', hint: 'Clean, no trash in seats' },
  { key: 'tools', label: 'Tool cab', hint: 'Broom and shovel' },
  { key: 'pile', label: 'Consolidation pile', hint: 'As you left it' },
  { key: 'gear', label: 'Phone + clipboard', hint: 'Returned' },
]

export const DUMP_LABEL = Object.fromEntries(DUMPS.map(d => [d.key, d.label]))

// What the morning operator reads: "MT", "Republic", "Partial · Transfer".
export function statusLabel(r) {
  if (!r) return ''
  if (r.load === 'mt') return 'MT'
  const dump = DUMP_LABEL[r.dump] || '?'
  return r.load === 'partial' ? `Partial · ${dump}` : dump
}

export function gasLabel(g) { return g === 'full' ? 'Full gas' : `${g} tank` }

// form: { truckId, load, dump, gas, gasNote, name, photos: { [slot]: { path } } }
export function missingForSubmit(form) {
  const out = []
  if (!form.truckId) out.push('truck')
  if (!form.load) out.push('load')
  if (form.load && form.load !== 'mt' && !form.dump) out.push('where it dumps')
  if (!form.gas) out.push('gas')
  if (LOW_GAS.has(form.gas) && !String(form.gasNote || '').trim()) out.push('why it isn\'t gassed')
  const photosLeft = PHOTO_SLOTS.filter(s => !form.photos?.[s.key]?.path).length
  if (photosLeft) out.push(`${photosLeft} photo${photosLeft === 1 ? '' : 's'}`)
  if (!String(form.name || '').trim()) out.push('your name')
  return out
}

export function buildReport(form, truckName, id) {
  return {
    id,
    truck_id: form.truckId,
    truck_name: truckName,
    load: form.load,
    dump: form.load === 'mt' ? null : form.dump,
    gas: form.gas,
    gas_note: LOW_GAS.has(form.gas) ? form.gasNote.trim() : null,
    submitted_by: form.name.trim(),
    photos: PHOTO_SLOTS.map(s => ({ slot: s.key, path: form.photos[s.key].path, taken_at: form.photos[s.key].takenAt || null })),
  }
}

export const FRESH_HOURS = 20      // a report this recent counts as "last night's"
export const OLD_PHOTO_HOURS = 12  // photo file older than this at submit time looks reused
export const PHOTO_DAYS = 7

const H = 3600000

// Latest report per truck. reports must include submitted_at.
export function latestByTruck(reports) {
  const out = {}
  for (const r of reports) {
    const cur = out[r.truck_id]
    if (!cur || Date.parse(r.submitted_at) > Date.parse(cur.submitted_at)) out[r.truck_id] = r
  }
  return out
}

// Things the morning operator should look at.
export function reportFlags(r, now = Date.now()) {
  if (!r) return [{ key: 'none', text: 'No EOD', level: 'muted' }]
  const flags = []
  const age = now - Date.parse(r.submitted_at)
  if (age > FRESH_HOURS * H) flags.push({ key: 'stale', text: `Last EOD ${Math.floor(age / (24 * H)) || 1}d ago`, level: 'muted' })
  if (LOW_GAS.has(r.gas)) flags.push({ key: 'gas', text: `${r.gas} tank: ${r.gas_note || 'no reason'}`, level: 'warn' })
  if (r.load === 'partial') flags.push({ key: 'partial', text: 'Partial: check the pile photo', level: 'warn' })
  const sub = Date.parse(r.submitted_at)
  const oldPhotos = (r.photos || []).filter(p => p.taken_at && sub - Date.parse(p.taken_at) > OLD_PHOTO_HOURS * H)
  if (oldPhotos.length) flags.push({ key: 'oldphoto', text: `${oldPhotos.length} photo${oldPhotos.length === 1 ? '' : 's'} not taken today`, level: 'bad' })
  return flags
}

export function isFresh(r, now = Date.now()) {
  return !!r && now - Date.parse(r.submitted_at) <= FRESH_HOURS * H
}

export function photoPath(dayStr, truckNum, slot, id) {
  return `${dayStr}/${truckNum}-${slot}-${id}.jpg`
}

// Date folders ("2026-12-08") older than PHOTO_DAYS, given today's date string.
export function expiredFolders(folders, todayStr) {
  const today = Date.parse(todayStr + 'T00:00:00Z')
  return folders.filter(f => /^\d{4}-\d{2}-\d{2}$/.test(f) && (today - Date.parse(f + 'T00:00:00Z')) / (24 * H) > PHOTO_DAYS)
}

export function timeLabel(iso, now = Date.now()) {
  const d = new Date(iso)
  const sameDay = new Date(now).toDateString() === d.toDateString()
  const t = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  if (sameDay) return `today ${t}`
  const y = new Date(now - 24 * H)
  if (y.toDateString() === d.toDateString()) return `yesterday ${t}`
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) + ` ${t}`
}

// Trucks marked "Can't drive" on the Fleet board: truckId -> open can't-drive issues.
// tasks are Fleet board issues ({ memberId, down, resolved_at, name }).
export function downByTruck(tasks) {
  const out = {}
  for (const t of tasks || []) {
    if (!t.down || t.resolved_at) continue
    ;(out[t.memberId] ||= []).push(t)
  }
  return out
}
export const downText = issues => issues.map(i => i.name).filter(Boolean).join(', ')

// ---------- status that lasts, and manager updates ----------
// A truck's status is its newest known fact: the last End of Day, or a manager's update
// (e.g. a partial that another team topped up) if that came later. It stays until something newer arrives.
export function latestUpdateByTruck(updates) {
  const out = {}
  for (const u of updates || []) {
    const cur = out[u.truck_id]
    if (!cur || Date.parse(u.updated_at) > Date.parse(cur.updated_at)) out[u.truck_id] = u
  }
  return out
}
export function currentStatus(report, update) {
  if (!report && !update) return null
  const byUpdate = !!update && (!report || Date.parse(update.updated_at) > Date.parse(report.submitted_at))
  const src = byUpdate ? update : report
  return {
    load: src.load, dump: src.dump ?? null,
    at: byUpdate ? update.updated_at : report.submitted_at,
    by: byUpdate ? update.updated_by : report.submitted_by,
    note: byUpdate ? (update.note || null) : null,
    source: byUpdate ? 'update' : 'eod',
    report: report || null,
  }
}
// Whole calendar days between two moments, on the phone's local calendar (0 = today, 1 = yesterday).
export function daysAgo(iso, now = Date.now()) {
  const a = new Date(iso), b = new Date(now)
  const day = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  return Math.max(0, Math.round((day(b) - day(a)) / 86400000))
}
export function ageLabel(iso, now = Date.now()) {
  const n = daysAgo(iso, now)
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`
}
// Which rows a filter chip keeps. Status filters look at the truck's current status, however old;
// 'none' means no End of Day or update on record at all (an older End of Day still counts as one).
export function matchesFilter(filter, st, fresh, down, r = null, now = Date.now()) {
  if (filter === 'all') return true
  if (filter === 'down') return !!down
  if (down) return false // can't-drive trucks only show under All and Can't drive
  if (filter === 'stale') return !fresh // running truck with nothing newer than FRESH_HOURS
  if (filter === 'gas') return isFresh(r, now) && LOW_GAS.has(r.gas)
  if (filter === 'photo') return isFresh(r, now) && reportFlags(r, now).some(f => f.key === 'oldphoto')
  if (filter === 'none') return !st
  if (!st) return false
  if (filter === 'mt') return st.load === 'mt'
  if (filter === 'partial') return st.load === 'partial'
  return st.load === 'full' && st.dump === filter
}
// A status (from currentStatus) counts as "checked in" when its newest fact, EOD or manager update, is recent.
export function isFreshStatus(st, now = Date.now()) {
  return !!st && now - Date.parse(st.at) <= FRESH_HOURS * H
}
// Shared by the yard list and the Fleet board: reports + updates -> each truck's current status.
// Returns { latest, latestUpd, byTruck } where byTruck[truckId] = currentStatus(...) or null.
export function yardStatus(reports, updates, truckIds) {
  const latest = latestByTruck(reports || [])
  const latestUpd = latestUpdateByTruck(updates || [])
  const byTruck = {}
  for (const id of truckIds) byTruck[id] = currentStatus(latest[id] || null, latestUpd[id] || null)
  return { latest, latestUpd, byTruck }
}
// The fact (EOD or manager update) just before a truck's newest one, for "undo".
// Returns { load, dump, at, by, label } or null.
export function previousFact(reports, updates, truckId) {
  const facts = [
    ...(reports || []).filter(r => r.truck_id === truckId).map(r => ({ load: r.load, dump: r.dump ?? null, at: r.submitted_at, by: r.submitted_by })),
    ...(updates || []).filter(u => u.truck_id === truckId).map(u => ({ load: u.load, dump: u.dump ?? null, at: u.updated_at, by: u.updated_by })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  return facts[1] || null
}
// A compensating status update that puts a truck back to an earlier load/dump. Nothing is deleted.
export function buildRestore(truck, prev, name, id, note) {
  if (!prev) return null
  return {
    id, truck_id: truck.id, truck_name: truck.name,
    load: prev.load, dump: prev.load === 'mt' ? null : prev.dump,
    note: note || null, updated_by: String(name).trim(),
  }
}
export const DUMPED_NOTE = 'Dumped'
// Trucks that still have a load to take to a dump site, grouped by site.
// rows: [{ truck, st, down }]. Returns [{ key, label, trucks:[numbers], full, partial }] for sites that have trucks.
export function dumpRun(rows) {
  const out = {}
  for (const x of rows) {
    if (x.down || !x.st || x.st.load === 'mt' || !x.st.dump || !DUMP_LABEL[x.st.dump]) continue
    const o = out[x.st.dump] ||= { key: x.st.dump, label: DUMP_LABEL[x.st.dump], trucks: [], full: 0, partial: 0 }
    o.trucks.push(x.truck.name.replace(/^truck\s*/i, ''))
    o[x.st.load === 'full' ? 'full' : 'partial']++
  }
  return DUMPS.map(d => out[d.key]).filter(Boolean)
}
export function buildDumped(truck, name, id, from) {
  return { id, truck_id: truck.id, truck_name: truck.name, load: 'mt', dump: null, note: `${DUMPED_NOTE}${from ? ` (was ${from})` : ''}`, updated_by: String(name).trim() }
}
// Items for the morning brief card. rows: [{ truck, r, st, fresh, down }] (fresh = status is fresh).
// Each item: { key, tone, text, trucks, filter }.
export function morningBrief(rows, now = Date.now()) {
  const num = x => x.truck.name.replace(/^truck\s*/i, '')
  const list = xs => xs.map(num).join(', ')
  const items = []
  const down = rows.filter(x => x.down)
  const running = rows.filter(x => !x.down)
  if (down.length) items.push({ key: 'down', tone: 'bad', text: `${down.length} can't drive: ${list(down)}`, trucks: down.map(num), filter: 'down' })
  const gas = running.filter(x => isFresh(x.r, now) && LOW_GAS.has(x.r.gas))
  if (gas.length) items.push({ key: 'gas', tone: 'warn', text: `${gas.length} need gas: ${list(gas)}`, trucks: gas.map(num), filter: 'gas' })
  const photo = running.filter(x => isFresh(x.r, now) && reportFlags(x.r, now).some(f => f.key === 'oldphoto'))
  if (photo.length) items.push({ key: 'photos', tone: 'bad', text: `${photo.length} truck${photo.length === 1 ? '' : 's'} with photos not taken today: ${list(photo)}`, trucks: photo.map(num), filter: 'photo' })
  const missing = running.filter(x => !isFreshStatus(x.st, now))
  if (missing.length) items.push({ key: 'missing', tone: 'warn', text: `${missing.length} truck${missing.length === 1 ? ' hasn\'t' : 's haven\'t'} checked in: ${list(missing)}`, trucks: missing.map(num), filter: 'stale' })
  const bySite = {}
  for (const x of running) if (x.st?.load === 'partial' && DUMP_LABEL[x.st.dump]) (bySite[x.st.dump] ||= []).push(x)
  for (const d of DUMPS) {
    const g = bySite[d.key]
    if (g && g.length >= 2) items.push({ key: `combine-${d.key}`, tone: 'info', text: `Partials at ${d.label}: ${list(g)} could combine`, trucks: g.map(num), filter: 'partial' })
  }
  return items
}
export function missingForUpdate(form) {
  const out = []
  if (!form.load) out.push('what is in the truck')
  if (form.load && form.load !== 'mt' && !form.dump) out.push('where it dumps')
  if (!String(form.name || '').trim()) out.push('your name')
  return out
}
export function buildUpdate(form, truck, id) {
  return {
    id, truck_id: truck.id, truck_name: truck.name,
    load: form.load, dump: form.load === 'mt' ? null : form.dump,
    note: String(form.note || '').trim() || null,
    updated_by: String(form.name).trim(),
  }
}
