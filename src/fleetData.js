import { supabase } from './supabase'

// The new fleet columns exist only after supabase/fleet_columns.sql has been run.
// Check once; until then, save without them so reporting still works.
const EXTRA = ['category', 'reported_by', 'resolved_by', 'reported_at', 'last_reported_at', 'report_count', 'down']
let hasColsPromise = null
export function hasFleetColumns() {
  if (!hasColsPromise) {
    hasColsPromise = supabase.from('tasks').select('category, report_count, down').limit(1)
      .then(({ error }) => !error)
  }
  return hasColsPromise
}

async function clean(row) {
  if (await hasFleetColumns()) return row
  const out = { ...row }
  for (const k of EXTRA) delete out[k]
  return out
}

// App keeps tasks as { ...dbRow, memberId, completions }
export const toLocal = row => ({ ...row, memberId: row.member_id, completions: {} })

export async function insertIssue(row) {
  const { error } = await supabase.from('tasks').insert(await clean(row))
  if (error) throw error
}

export async function updateIssue(id, fields) {
  const { error } = await supabase.from('tasks').update(await clean(fields)).eq('id', id)
  if (error) throw error
}

export async function deleteIssue(id) {
  const { error } = await supabase.from('tasks').delete().eq('id', id)
  if (error) throw error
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
