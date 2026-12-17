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

export const PHOTO_SLOTS = [
  { key: 'bed', label: 'Truck bed', hint: 'Shows MT or the load' },
  { key: 'cab', label: 'Cab', hint: 'Clean, no trash in seats' },
  { key: 'tools', label: 'Tool cab', hint: 'Broom and shovel' },
  { key: 'pile', label: 'Consolidation pile', hint: 'As you left it' },
  { key: 'gear', label: 'Phone + clipboard', hint: 'Returned' },
]

const DUMP_LABEL = Object.fromEntries(DUMPS.map(d => [d.key, d.label]))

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
