import { supabase } from './supabase'
import { mountainDate, weekStart } from './gauntlet/index.js'
import { normName } from './gauntlet/hubLogic.js'

const missing = error => /relation .* does not exist|could not find the table|schema cache/i.test(error?.message || '')

/** Operator names for the "Who's playing?" chips. Returns { names, error }. */
export async function loadRoster() {
  const { data, error } = await supabase.from('attendance_members').select('name').order('name')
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
 * Save one Daily result. Returns { status }: 'saved', 'duplicate' (already saved: counts as success),
 * 'missing' (table not created yet) or 'error'.
 */
export async function saveDailyScore(player, s) {
  const row = {
    player: normName(player), mode: 'daily', day: s.day,
    plan_over: Math.round(s.planOver), curve_over: Math.round(s.curveOver), total_over: Math.round(s.totalOver),
    stars: s.stars, plan_cost: Math.round(s.planCost), best_cost: Math.round(s.bestCost),
  }
  const { error } = await supabase.from('gauntlet_scores').insert(row)
  if (!error) return { status: 'saved' }
  if (error.code === '23505' || /duplicate key|unique/i.test(error.message || '')) return { status: 'duplicate' }
  if (missing(error)) return { status: 'missing' }
  return { status: 'error', error }
}

/** Daily rows for the week containing `today` (week starts Tuesday 00:00 Mountain). Returns { rows, error, missingTable }. */
export async function loadWeekScores(today = mountainDate()) {
  const { data, error } = await supabase
    .from('gauntlet_scores')
    .select('player, day, total_over, plan_over, curve_over, stars')
    .eq('mode', 'daily')
    .gte('day', weekStart(today))
    .lte('day', today)
    .limit(2000)
  if (error) return { rows: [], error, missingTable: missing(error) }
  return { rows: data || [], error: null, missingTable: false }
}

/** A player's most recent Daily results. Returns { rows, error }. */
export async function loadMyResults(player, limit = 7) {
  const { data, error } = await supabase
    .from('gauntlet_scores')
    .select('day, total_over, plan_over, curve_over, stars')
    .eq('mode', 'daily').eq('player', normName(player))
    .order('day', { ascending: false }).limit(limit)
  if (error) return { rows: [], error }
  return { rows: data || [], error: null }
}
