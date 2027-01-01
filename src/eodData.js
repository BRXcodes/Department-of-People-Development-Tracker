import { supabase } from './supabase'
// SHARED STATUS LOADER (for FleetBoard and anything else that shows a truck's EOD status):
//   import { loadYardStatus } from './eodData'            // path as seen from src/
//   const y = await loadYardStatus(trucks.map(t => t.id)) // trucks = [{ id, name }]
//   y.byTruck[truckId]  -> currentStatus(): { load, dump, at, by, note, source:'eod'|'update', report } or null
//   y.reports / y.updates / y.latest / y.latestUpd, y.error, y.missingTable, y.updatesMissing, y.partial (older statuses failed to load)
// Print it with statusLabel(st) from eodLogic; use isFreshStatus(st) to decide if it is "last night's".
// Gas and photos come from st.report (only trust them when isFresh(st.report)).
import { expiredFolders, yardStatus } from './eodLogic'

const BUCKET = 'eod-photos'
const MAX_SIDE = 1280
const QUALITY = 0.72

// Shrink a camera photo to ~150-250 KB JPEG before upload. Respects phone rotation.
export async function compressImage(file) {
  let bitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    bitmap = await new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error("Couldn't read that photo"))
      img.src = URL.createObjectURL(file)
    })
  }
  const w = bitmap.width, h = bitmap.height
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', QUALITY))
  if (!blob) throw new Error("Couldn't process that photo")
  return blob
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

// Upload with retries, for spotty yard signal.
export async function uploadPhoto(blob, path, tries = 3) {
  let lastErr
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(1200 * i)
    const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false })
    if (!error) return path
    lastErr = error
    if (/already exists|duplicate/i.test(error.message)) return path // a retry after a lost response
    if (/bucket not found|row-level security|not allowed/i.test(error.message)) break // retrying won't help
  }
  throw new Error(lastErr?.message || 'Upload failed')
}

export function photoUrl(path) {
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
}

export async function insertReport(row, tries = 3) {
  let lastErr
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(1200 * i)
    const { error } = await supabase.from('eod_reports').insert(row)
    if (!error) return
    lastErr = error
    if (/duplicate key/i.test(error.message)) return // first try landed, response was lost
    if (error.code && /^(23|42)/.test(error.code)) break // a rule or missing table: retrying won't help
  }
  throw new Error(lastErr?.message || 'Save failed')
}

// Reports from the last `days` days. { reports, error, missingTable }
export async function fetchRecentReports(days = 8) {
  const since = new Date(Date.now() - days * 86400000).toISOString()
  const { data, error } = await supabase.from('eod_reports').select('*').gte('submitted_at', since).order('submitted_at', { ascending: false })
  if (error) return { reports: [], error, missingTable: /does not exist|could not find the table|schema cache/i.test(error.message) }
  return { reports: data || [], error: null, missingTable: false }
}

// The newest report for each of these trucks, however old (so a truck that sat unused for two weeks still shows its status).
// One query for all of them; the newest per truck is picked here. Throws on error.
export async function fetchLatestReports(truckIds) {
  if (!truckIds.length) return []
  // One small query per truck, so a truck idle for weeks is never crowded out by other trucks' rows.
  const rows = await Promise.all(truckIds.map(async id => {
    const { data, error } = await supabase.from('eod_reports').select('*').eq('truck_id', id).order('submitted_at', { ascending: false }).limit(1)
    if (error) throw new Error(error.message)
    return data?.[0] || null
  }))
  return rows.filter(Boolean)
}
// Manager status updates. { updates, missingTable }
export async function fetchStatusUpdates(days = 120) {
  const since = new Date(Date.now() - days * 86400000).toISOString()
  const { data, error } = await supabase.from('eod_status_updates').select('*').gte('updated_at', since).order('updated_at', { ascending: false })
  if (error) {
    const missingTable = /does not exist|could not find the table|schema cache/i.test(error.message)
    return { updates: [], missingTable, error: missingTable ? null : error }
  }
  return { updates: data || [], missingTable: false, error: null }
}
export async function insertStatusUpdate(row) {
  const { data, error } = await supabase.from('eod_status_updates').insert(row).select().single()
  if (error) {
    const e = new Error(error.message); e.missingTable = /does not exist|could not find the table|schema cache/i.test(error.message); throw e
  }
  return data
}
// Crew assignments (who is in which truck). Needs supabase/eod_crew.sql. { rows, missingTable }
export async function fetchCrew(days = 14) {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)
  const { data, error } = await supabase.from('eod_crew').select('*').gte('day', since).order('day', { ascending: false })
  if (error) {
    const missingTable = /does not exist|could not find the table|schema cache/i.test(error.message)
    return { rows: [], missingTable, error: missingTable ? null : error }
  }
  return { rows: data || [], missingTable: false, error: null }
}
export async function saveCrew(row) {
  const { data, error } = await supabase.from('eod_crew').upsert(row, { onConflict: 'day,truck_id' }).select().single()
  if (error) { const e = new Error(error.message); e.missingTable = /does not exist|could not find the table|schema cache/i.test(error.message); throw e }
  return data
}
// ---------- Start of Day (morning truck check-out) ----------
// Needs supabase/sod_reports.sql. { rows, missingTable }
export async function fetchSod(days = 14) {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)
  const { data, error } = await supabase.from('sod_reports').select('*').gte('day', since).order('submitted_at', { ascending: false })
  if (error) {
    const missingTable = /does not exist|could not find the table|schema cache/i.test(error.message)
    return { rows: [], missingTable, error: missingTable ? null : error }
  }
  return { rows: data || [], missingTable: false, error: null }
}
export async function insertSod(row) {
  const { error } = await supabase.from('sod_reports').insert(row)
  if (error) { const e = new Error(error.message); e.missingTable = /does not exist|could not find the table|schema cache/i.test(error.message); throw e }
  return row
}
// Mark a truck's tools returned (from EOD): stores the returned-tool photo.
export async function returnSodTools(id, photoPath) {
  const { data, error } = await supabase.from('sod_reports').update({ tool_returned_photo: photoPath, returned_at: new Date().toISOString() }).eq('id', id).select().single()
  if (error) throw new Error(error.message)
  return data
}
// ---------- Fuel (pump-screen photos, OCR'd on-device, for the gas rebate audit) ----------
// Needs supabase/fuel_logs.sql. { rows, missingTable }
export async function fetchFuelLogs(days = 90) {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)
  const { data, error } = await supabase.from('fuel_logs').select('*').gte('day', since).order('logged_at', { ascending: false })
  if (error) {
    const missingTable = /does not exist|could not find the table|schema cache/i.test(error.message)
    return { rows: [], missingTable, error: missingTable ? null : error }
  }
  return { rows: data || [], missingTable: false, error: null }
}
export async function insertFuelLog(row) {
  const { error } = await supabase.from('fuel_logs').insert(row)
  if (error) { const e = new Error(error.message); e.missingTable = /does not exist|could not find the table|schema cache/i.test(error.message); throw e }
  return row
}
export async function updateFuelLog(id, patch) {
  const { data, error } = await supabase.from('fuel_logs').update(patch).eq('id', id).select().single()
  if (error) throw new Error(error.message)
  return data
}
// Delete photo folders older than 7 days. Runs at most once a day per device.
// The storage rules only allow deleting photos older than 7 days, so this can't remove fresh ones.
export async function cleanupOldPhotos(todayStr) {
  const KEY = 'tm-eod-cleanup'
  if (localStorage.getItem(KEY) === todayStr) return 0
  const { data: folders, error } = await supabase.storage.from(BUCKET).list('', { limit: 1000 })
  if (error) return 0
  let removed = 0
  for (const folder of expiredFolders((folders || []).map(f => f.name), todayStr)) {
    const { data: files } = await supabase.storage.from(BUCKET).list(folder, { limit: 1000 })
    const paths = (files || []).filter(f => f.name).map(f => `${folder}/${f.name}`)
    if (paths.length) {
      const { error: delErr } = await supabase.storage.from(BUCKET).remove(paths)
      if (!delErr) removed += paths.length
    }
  }
  localStorage.setItem(KEY, todayStr)
  return removed
}

// Half-finished form survives a locked phone or a reload (photos are already uploaded).
const DRAFT_KEY = 'tm-eod-draft'
const DRAFT_HOURS = 3
export function saveDraft(form) {
  localStorage.setItem(DRAFT_KEY, JSON.stringify({ form, at: Date.now() }))
}
export function loadDraft(truckId) {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null')
    if (!d || Date.now() - d.at > DRAFT_HOURS * 3600000) return null
    if (truckId && d.form.truckId !== truckId) return null
    return d.form
  } catch { return null }
}
export function clearDraft() { localStorage.removeItem(DRAFT_KEY) }

// Everything a screen needs to show truck status. truckIds: ids of the trucks to cover.
// Never throws. { reports, updates, latest, latestUpd, byTruck, error, missingTable, updatesMissing, updatesError, partial }
export async function loadYardStatus(truckIds, days = 8) {
  const r = await fetchRecentReports(days)
  const u = await fetchStatusUpdates()
  let older = [], partial = false
  if (!r.error) {
    const have = new Set(r.reports.map(x => x.truck_id))
    try { older = await fetchLatestReports(truckIds.filter(id => !have.has(id))) } catch { partial = true }
  }
  const reports = [...r.reports, ...older]
  return { ...yardStatus(reports, u.updates, truckIds), reports, updates: u.updates, error: r.error, missingTable: r.missingTable, updatesMissing: u.missingTable, updatesError: u.error || null, partial }
}
