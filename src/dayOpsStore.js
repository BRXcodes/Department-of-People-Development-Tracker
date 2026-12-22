// DAY-OPS data helpers. Every function takes the Supabase client (`db`) first, so tests can pass a fake.
// dayPlanData.js and the Attendance / Safety pages call these with the real client.
import { ATT_TYPES } from './dayOpsRules.js'
export const isMissingTable = e => /does not exist|could not find the table|schema cache/i.test(e?.message || '')
const isDuplicate = e => /duplicate|unique/i.test(e?.message || '')

// ---------- day plans ----------
// Save with a version check so two people editing the same day don't silently overwrite each other.
// Returns { ok, version } or { conflict: true } or { error }.
export async function savePlan(db, date, plan, version) {
  if (version == null) {
    const { error } = await db.from('day_plans').insert({ day: date, plan, version: 1 })
    if (!error) return { ok: true, version: 1 }
    if (isDuplicate(error)) return { conflict: true }
    return { error }
  }
  const { data, error } = await db.from('day_plans')
    .update({ plan, version: version + 1, updated_at: new Date().toISOString() })
    .eq('day', date).eq('version', version).select('version')
  if (error) return { error }
  if (!data?.length) return { conflict: true }
  return { ok: true, version: data[0].version }
}
// The saved row for one day: { row } (row is null when nothing is saved) or { error }.
export async function fetchPlanRow(db, date) {
  const { data, error } = await db.from('day_plans').select('day, plan, version, updated_at').eq('day', date).limit(1)
  if (error) return { error }
  return { row: data?.[0] || null }
}
// "Keep mine" after a conflict: read the server's current version, then save my plan over it.
// If someone saves again in between, this returns { conflict: true } again.
export async function keepMine(db, date, plan) {
  const cur = await fetchPlanRow(db, date)
  if (cur.error) return { error: cur.error }
  return savePlan(db, date, plan, cur.row ? cur.row.version : null)
}

// ---------- attendance ----------
// One attendance_incidents row, same shape HQ and the Attendance page write.
export function attendanceRow({ id, employeeId, type, date, note = null }) {
  return { id, employee_id: employeeId, type, points: ATT_TYPES[type]?.points ?? 0, note: note || null, date }
}
// True when this person already has an incident of this type on this date.
export const alreadyLogged = (incidents, employeeId, type, date) =>
  (incidents || []).some(i => i.employee_id === employeeId && i.type === type && String(i.date).slice(0, 10) === date)
export async function insertRow(db, table, row) {
  const { error } = await db.from(table).insert(row)
  return error ? { error } : { ok: true }
}
export async function deleteRow(db, table, id) {
  const { error } = await db.from(table).delete().eq('id', id)
  return error ? { error } : { ok: true }
}
export const logAttendance = (db, row) => insertRow(db, 'attendance_incidents', row)
// Reads that must never break a screen: an error (missing table) becomes an empty list.
export async function softSelect(db, table, columns) {
  const r = await db.from(table).select(columns)
  return r.error ? [] : r.data || []
}
export const ERR_TEXT = "Couldn't save. Check your connection and try again."
