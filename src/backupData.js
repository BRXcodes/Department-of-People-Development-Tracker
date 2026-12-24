import { supabase } from './supabase'

const missing = e => /does not exist|could not find the table|schema cache/i.test(e?.message || '')

// Every table the app uses. push_subscriptions is left out (browser push keys, not business data).
export const BACKUP_TABLES = [
  'teams', 'members', 'tasks', 'completions',
  'attendance_members', 'attendance_incidents', 'safety_members', 'safety_incidents',
  'scenario_members', 'scenario_schedule', 'scenario_results', 'pd_roster', 'slc_schedule', 'day_plans',
  'employee_profiles', 'coaching_logs', 'employee_wins', 'engine_employees',
  'loco_opportunities', 'shop_posts', 'eod_reports', 'route_days', 'leaderboard_snapshots', 'archives',
]

// Sort columns for stable paging (default: id).
const PAGE_ORDER = { completions: ['task_id', 'day'], scenario_results: ['schedule_id'], leaderboard_snapshots: ['id'] }
// Save a copy of what's about to be deleted. Returns { ok } or { missingTable } or { error }.
export async function archive(kind, label, data) {
  const { error } = await supabase.from('archives').insert({ kind, label, data })
  if (!error) return { ok: true }
  if (missing(error)) return { missingTable: true }
  return { error }
}

// Archive first; if backups aren't set up, ask before going ahead without one.
// Returns true when it's OK to delete.
export async function archiveOrAsk(kind, label, data) {
  const r = await archive(kind, label, data)
  if (r.ok) return true
  const why = r.missingTable ? "Backups aren't set up yet (run supabase/archives.sql)." : `Couldn't save a backup: ${r.error.message}.`
  return window.confirm(`${why}\n\nDelete anyway, with no way to get it back?`)
}

// Completions for a set of tasks, in chunks (URL length).
export async function completionsFor(taskIds) {
  const out = []
  for (let i = 0; i < taskIds.length; i += 100) {
    const { data, error } = await supabase.from('completions').select('*').in('task_id', taskIds.slice(i, i + 100))
    if (error) throw error
    out.push(...(data || []))
  }
  return out
}

// Read every row of every table (1,000 rows per request) into one object.
export async function exportAll(onProgress = () => {}) {
  const out = { exported_at: new Date().toISOString(), tables: {} }
  for (const [i, t] of BACKUP_TABLES.entries()) {
    onProgress(`${t} (${i + 1}/${BACKUP_TABLES.length})`)
    const rows = []
    // Pages need a stable order or rows can be skipped or repeated between requests.
    const orderBy = PAGE_ORDER[t] || ['id']
    let ordered = true
    for (let from = 0; ; from += 1000) {
      let q = supabase.from(t).select('*')
      if (ordered) for (const col of orderBy) q = q.order(col)
      let { data, error } = await q.range(from, from + 999)
      if (error && ordered && /column .*does not exist/i.test(error.message || '')) { // no such sort column: page without ordering
        if (from > 0) throw new Error(`${t}: ${error.message}`)
        ordered = false
        ;({ data, error } = await supabase.from(t).select('*').range(from, from + 999))
      }
      if (error) { if (missing(error)) break; throw new Error(`${t}: ${error.message}`) }
      rows.push(...(data || []))
      if (!data || data.length < 1000) break
    }
    out.tables[t] = rows
  }
  return out
}

export function downloadJson(obj, filename) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
