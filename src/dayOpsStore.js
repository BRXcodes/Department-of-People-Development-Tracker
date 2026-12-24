// DAY-OPS data helpers. Every function takes the Supabase client (`db`) first, so tests can pass a fake.
// dayPlanData.js calls these with the real client.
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

export const ERR_TEXT = "Couldn't save. Check your connection and try again."
