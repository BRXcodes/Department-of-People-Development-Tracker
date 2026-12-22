import { supabase } from './supabase'
import { fixedNoteText, columnMissing } from './fleetLogic'

// The new fleet columns exist only after supabase/fleet_columns.sql has been run.
// Check once; until then, save without them so reporting still works.
const EXTRA = ['category', 'reported_by', 'resolved_by', 'reported_at', 'last_reported_at', 'report_count', 'down']
// Only a "column does not exist" answer is remembered. A network or server error is not cached, and the columns are
// assumed present for that call (a failed save then shows its own error instead of silently dropping fields).
let hasColsPromise = null
export function hasFleetColumns() {
  if (!hasColsPromise) {
    const p = supabase.from('tasks').select('category, report_count, down').limit(1)
      .then(({ error }) => (error && !columnMissing(error) ? (hasColsPromise = null, true) : !error))
      .catch(() => { hasColsPromise = null; return true })
    hasColsPromise = p
  }
  return hasColsPromise
}

const REPAIR_EXTRA = ['resolution_note', 'cost']
let hasRepairPromise = null
// True once supabase/fleet_repairs.sql has been run.
export function hasRepairColumns() {
  if (!hasRepairPromise) {
    hasRepairPromise = supabase.from('tasks').select('resolution_note, cost').limit(1)
      .then(({ error }) => (error && !columnMissing(error) ? (hasRepairPromise = null, true) : !error))
      .catch(() => { hasRepairPromise = null; return true })
  }
  return hasRepairPromise
}
async function clean(row) {
  const out = { ...row }
  if (!(await hasFleetColumns())) for (const k of EXTRA) delete out[k]
  if (!(await hasRepairColumns())) for (const k of REPAIR_EXTRA) delete out[k]
  return out
}
// App keeps tasks as { ...dbRow, memberId, completions }
export const toLocal = row => ({ ...row, memberId: row.member_id, completions: {} })
// Live sync pauses while one of our own writes is in flight, so a poll cannot undo an optimistic change.
let pending = 0
export const writesPending = () => pending > 0
// Counts finished writes: a poll that started before a write finished can hold stale rows, so it compares this before and after fetching.
let writeEpoch = 0
export const writeCount = () => writeEpoch
async function tracked(fn) {
  pending++
  try { return await fn() } finally { pending--; writeEpoch++ }
}
export const trackWrite = tracked
export const insertIssue = row => tracked(async () => {
  const { error } = await supabase.from('tasks').insert(await clean(row))
  if (error) throw error
})
export const updateIssue = (id, fields) => tracked(async () => {
  const { error } = await supabase.from('tasks').update(await clean(fields)).eq('id', id)
  if (error) throw error
})
export const deleteIssue = id => tracked(async () => {
  const { error } = await supabase.from('tasks').delete().eq('id', id)
  if (error) throw error
})
// All rows of the truck team. Used by live sync.
export async function fetchTruckIssues(truckIds) {
  if (!truckIds.length) return []
  const { data, error } = await supabase.from('tasks').select('*').in('member_id', truckIds)
  if (error) throw error
  return data || []
}
// Fresh open issues of one truck, to catch a duplicate another phone just reported.
export async function fetchOpenForTruck(truckId) {
  const { data, error } = await supabase.from('tasks').select('*').eq('member_id', truckId).is('resolved_at', null)
  if (error) throw error
  return (data || []).filter(r => (r.days || []).includes('issue')).map(toLocal)
}
// Add one report to an issue without losing a simultaneous one: compare-and-set on report_count.
export async function bumpIssue(id, extra = {}) {
  return tracked(async () => {
    if (!(await hasFleetColumns())) return { fields: { ...extra }, before: {} } // nothing to count until the SQL is run
    for (let i = 0; i < 4; i++) {
      const { data, error } = await supabase.from('tasks').select('report_count, last_reported_at, description').eq('id', id).single()
      if (error) throw error
      const before = { report_count: data.report_count || 1, last_reported_at: data.last_reported_at || null, description: data.description || '' }
      const fields = { report_count: before.report_count + 1, last_reported_at: new Date().toISOString(), ...extra }
      const { data: hit, error: e2 } = await supabase.from('tasks').update(await clean(fields)).eq('id', id).eq('report_count', before.report_count).select('id')
      if (e2) throw e2
      if (hit && hit.length) return { fields, before }
    }
    throw new Error('Busy, please try again')
  })
}
// Mark fixed, with an optional repair note and cost. Falls back to the description when the columns are missing.
export async function resolveIssue(issue, { by = null, note = '', cost = null } = {}) {
  const resolved_at = new Date().toISOString()
  const fields = { resolved_at, resolved_by: by || null }
  await updateIssue(issue.id, fields)
  return { ...fields, ...(note || cost != null ? await addRepairNote(issue, note, cost) : {}) }
}
// Save the repair note. Returns the fields that changed (for local state).
export async function addRepairNote(issue, note, cost) {
  const n = String(note || '').trim()
  if (!n && cost == null) return {}
  let fields
  if (await hasRepairColumns()) fields = { resolution_note: n || null, cost }
  else {
    const line = fixedNoteText(n, cost)
    fields = { description: issue.description ? `${issue.description}\n${line}` : line }
  }
  await updateIssue(issue.id, fields)
  return fields
}
// Name remembered on this device, stamped on reports and fixes.
const NAME_KEY = 'tm-fleet-name'
export const getMyName = () => localStorage.getItem(NAME_KEY) || ''
export const setMyName = n => {
  const v = n.trim()
  v ? localStorage.setItem(NAME_KEY, v) : localStorage.removeItem(NAME_KEY)
  window.dispatchEvent(new Event('tm-fleet-name')) // let every open board update its chip
  return v
}

// Names on Truck Maintenance today, from the saved schedule. Returns null when there is no schedule (or the table is missing).
export async function fetchMaintenanceToday(date = new Date()) {
  const { mondayOf, onShiftToday } = await import('./slcLogic')
  const { data, error } = await supabase.from('slc_schedule').select('week_start, data, created_at')
    .eq('week_start', mondayOf(date)).order('created_at', { ascending: false }).limit(1)
  if (error || !data?.length) return null
  return onShiftToday(data[0].data || [], data[0].week_start, date)
}
