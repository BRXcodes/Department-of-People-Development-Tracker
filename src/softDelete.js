// Soft delete with a fail-soft probe. supabase/pd_soft_delete.sql adds `removed_at` to members,
// attendance_members and safety_members. Until it is run, every helper here behaves like the old code
// (no filter, real delete), so the current production schema keeps working.
// The first query that mentions removed_at tells us whether the column exists; the answer is remembered per table.
const known = {} // table -> true (column exists) | false (missing)
export const isRemovedAtError = e => !!e && /removed_at/i.test(`${e.message || ''} ${e.details || ''} ${e.hint || ''}`)
/** True once a query proved the column exists (so removals will be kept, not deleted). */
export const softDeleteOn = table => known[table] === true
export const resetSoftDeleteProbe = () => { for (const k of Object.keys(known)) delete known[k] }
/**
 * Read active rows. `make(filtered)` must return a supabase query; when `filtered` is true it must add
 * `.is('removed_at', null)`. If the column is missing the query is repeated without the filter.
 */
export async function activeRows(table, make) {
  if (known[table] !== false) {
    const r = await make(true)
    if (!r.error) { known[table] = true; return r }
    if (!isRemovedAtError(r.error)) return r
    known[table] = false
  }
  return make(false)
}
/**
 * Mark rows removed (kept in the database). Without the column this is a real delete, so pass `confirmHard`
 * (async, returns true to go ahead). If it returns false nothing is deleted and { cancelled: true } comes back.
 * Returns { error, soft, cancelled? }.
 */
export async function softRemove(sb, table, ids, now = new Date().toISOString(), confirmHard = null) {
  if (known[table] !== false) {
    const { error } = await sb.from(table).update({ removed_at: now }).in('id', ids)
    if (!error) { known[table] = true; return { error: null, soft: true } }
    if (!isRemovedAtError(error)) return { error, soft: false }
    known[table] = false
  }
  if (confirmHard && !(await confirmHard())) return { error: null, soft: false, cancelled: true }
  const { error } = await sb.from(table).delete().in('id', ids)
  return { error: error || null, soft: false }
}
/** Browser prompt used as `confirmHard` when removal would be permanent. */
export const confirmPermanent = what => async () => typeof window === 'undefined' || window.confirm(`Removing ${what} can't be undone yet (the "removed people" setup hasn't been run), so this deletes them for good. Continue?`)
/** Bring removed rows back. Fails soft (error returned) when the column does not exist. */
export async function restoreRows(sb, table, ids) {
  const { error } = await sb.from(table).update({ removed_at: null }).in('id', ids)
  return { error: error || null }
}
