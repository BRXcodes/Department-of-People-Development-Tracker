import { supabase } from './supabase'
import { activeRows } from './softDelete'
import { mountainDate, weekStart } from './gauntlet/index.js'
import { normName, buildScoreRow, classifySaveError } from './gauntlet/hubLogic.js'
import { classifyManagerError } from './gauntlet/managerLogic.js'

const missing = error => classifySaveError(error) === 'missing'
// Reads go through a view that hides created_at and flagged rows (see supabase/gauntlet_tables.sql); writes go to the table.
const READ = 'gauntlet_scores_public'

/** Operator names for the "Who's playing?" chips. Returns { names, error }. */
export async function loadRoster() {
  const { data, error } = await activeRows('attendance_members', f => { const q = supabase.from('attendance_members').select('name').order('name'); return f ? q.is('removed_at', null) : q })
  if (error) return { names: [], error }
  const seen = new Set()
  const names = []
  for (const r of data || []) {
    const n = normName(r.name)
    if (n && !seen.has(n.toLowerCase())) { seen.add(n.toLowerCase()); names.push(n) }
  }
  return { names, error: null }
}

/**
 * Save one Daily result (fields in buildScoreRow). Returns { status, error? }:
 * 'saved', 'duplicate' (already saved: counts as success), 'missing' (table not created: 404), 'rejected' (the database refused it: do not retry)
 * or 'error' (network or server trouble: keep it on the device and retry later). Never throws.
 */
export async function saveDailyScore(player, s) {
  try {
    const { error, status } = await supabase.from('gauntlet_scores').insert(buildScoreRow(player, s))
    const kind = classifySaveError(error ? { ...error, status: error.status ?? status } : null)
    return kind === 'saved' || kind === 'duplicate' ? { status: kind } : { status: kind, error }
  } catch (error) {
    return { status: 'error', error }
  }
}
const COLS = 'player, day, total_over, plan_over, curve_over, pct_over, stars, best_cost'
/** Daily rows for the week containing `today` (week starts Tuesday 00:00 Mountain). Returns { rows, error, missingTable }. */
export async function loadWeekScores(today = mountainDate()) {
  return loadRows(q => q.gte('day', weekStart(today)).lte('day', today))
}
/** Daily rows of the last `days` days (enough for the week board and every player's last 10 Dailies). Returns { rows, error, missingTable }. */
export async function loadRecentScores(today = mountainDate(), days = 70) {
  const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - days)
  return loadRows(q => q.gte('day', d.toISOString().slice(0, 10)).lte('day', today))
}
async function loadRows(filter) {
  try {
    const { data, error } = await filter(supabase.from(READ).select(COLS).eq('mode', 'daily')).order('day', { ascending: false }).limit(3000)
    if (error) return { rows: [], error, missingTable: missing(error) }
    return { rows: data || [], error: null, missingTable: false }
  } catch (error) {
    return { rows: [], error, missingTable: false }
  }
}
/** A player's most recent Daily results. Returns { rows, error }. */
export async function loadMyResults(player, limit = 7) {
  try {
    const { data, error } = await supabase
      .from(READ)
      .select('day, total_over, plan_over, curve_over, pct_over, stars, best_cost')
      .eq('mode', 'daily').eq('player', normName(player))
      .order('day', { ascending: false }).limit(limit)
    if (error) return { rows: [], error }
    return { rows: data || [], error: null }
  } catch (error) {
    return { rows: [], error }
  }
}

// ---- lessons, coach picks and the manager view (supabase/gauntlet_manager.sql). Every call fails soft: { status: 'missing' } when the SQL was not run.
const stat = error => { const k = classifyManagerError(error ? { ...error, status: error.status } : null); return k === 'ok' ? 'ok' : k }
/** Record one finished lesson run (fire and forget). run: { lesson, seed, stars, passed }. Returns { status }. Never throws. */
export async function saveLessonRun(player, run) {
  try {
    const row = { player: normName(player), lesson: Number(run.lesson), seed: String(run.seed).slice(0, 40), stars: Math.max(0, Math.min(3, Math.round(run.stars || 0))), passed: !!run.passed }
    const { error, status } = await supabase.from('gauntlet_lessons').insert(row)
    if (!error) return { status: 'saved' }
    const k = classifySaveError({ ...error, status: error.status ?? status })
    return { status: k === 'duplicate' ? 'saved' : k }
  } catch { return { status: 'error' } }
}
/** Active "coach picked" challenges (public, low sensitivity). Returns { rows, status }. */
export async function loadAssignments() {
  try {
    const { data, error } = await supabase.from('gauntlet_assignments').select('id, kind, lesson, target_type, target, note, due, created_at, archived_at').is('archived_at', null).order('created_at', { ascending: false }).limit(50)
    if (error) return { rows: [], status: stat(error) }
    return { rows: data || [], status: 'ok' }
  } catch { return { rows: [], status: 'error' } }
}
async function rpc(name, args) {
  try {
    const { data, error } = await supabase.rpc(name, args)
    if (error) return { data: null, status: stat(error) }
    return { data, status: 'ok' }
  } catch { return { data: null, status: 'error' } }
}
/** Coach reads. Each returns { rows, status } with status 'ok' | 'missing' | 'nokey' | 'forbidden' | 'error'. */
export async function loadManagerScores(code, days = 70) {
  const r = await rpc('gauntlet_manager_scores', { p_code: String(code ?? ''), p_days: days })
  return { rows: Array.isArray(r.data) ? r.data : [], status: r.status }
}
export async function loadManagerLessons(code, days = 200) {
  const r = await rpc('gauntlet_manager_lessons', { p_code: String(code ?? ''), p_days: days })
  return { rows: Array.isArray(r.data) ? r.data : [], status: r.status }
}
/** Pin a challenge. f: { kind, lesson, target_type, target, note, due }. Returns { status }. */
export async function createAssignment(code, f) {
  const r = await rpc('gauntlet_manager_assign', {
    p_code: String(code ?? ''), p_kind: f.kind, p_lesson: f.kind === 'lesson' ? Number(f.lesson) : null, p_target_type: f.target_type,
    p_target: f.target_type === 'person' ? normName(f.target) : null, p_note: f.note || null, p_due: f.due || null,
  })
  return { status: r.status }
}
export async function archiveAssignment(code, id) {
  const r = await rpc('gauntlet_manager_archive', { p_code: String(code ?? ''), p_id: id })
  return { status: r.status }
}
