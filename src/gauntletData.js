import { supabase } from './supabase'
import { activeRows } from './softDelete'
import { mountainDate, weekStart } from './gauntlet/index.js'
import { normName, buildScoreRow, classifySaveError } from './gauntlet/hubLogic.js'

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
