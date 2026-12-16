import { supabase } from './supabase'
import { addDays, mondayOf } from './dayPlanLogic'
import { rosterBoardLinks } from './pdData'

const missing = e => /does not exist|could not find the table|schema cache/i.test(e?.message || '')

// Everything the planner needs for one day. Trucks, board members and tasks come from the app.
export async function loadDay(date) {
  const [slc, sched, roster, att, routes, plan] = await Promise.all([
    supabase.from('slc_schedule').select('week_start, data, created_at').eq('week_start', mondayOf(date)).order('created_at', { ascending: false }).limit(1),
    supabase.from('scenario_schedule').select('*').eq('date', date),
    supabase.from('pd_roster').select('*'),
    supabase.from('attendance_members').select('id, name'),
    supabase.from('route_days').select('day, jobs').gte('day', addDays(date, -35)).lt('day', date),
    supabase.from('day_plans').select('day, plan, version, updated_at').eq('day', date).limit(1),
  ])
  const firstError = [slc, sched, att].find(r => r.error)?.error || null
  return {
    error: firstError,
    slc: slc.data?.[0] || null,
    schedule: sched.data || [],
    roster: roster.error ? [] : roster.data || [],
    attMembers: att.data || [],
    routeDays: routes.error ? [] : routes.data || [],
    saved: plan.error ? null : plan.data?.[0] || null,
    planTableMissing: missing(plan.error),
  }
}

// Board member id (People Development task board, first names) -> PD member's full name.
export function boardNameResolver(roster, boardMembers) {
  const { rosterIdFor } = rosterBoardLinks(roster, boardMembers)
  const rosterById = Object.fromEntries(roster.map(r => [r.id, r]))
  const boardById = Object.fromEntries(boardMembers.map(m => [m.id, m]))
  return id => rosterById[rosterIdFor[id]]?.name || boardById[id]?.name || null
}

// Save with a version check so two people editing the same day don't silently overwrite each other.
// Returns { ok, version } or { conflict: true } or { error }.
export async function savePlan(date, plan, version) {
  if (version == null) {
    const { error } = await supabase.from('day_plans').insert({ day: date, plan, version: 1 })
    if (!error) return { ok: true, version: 1 }
    if (/duplicate|unique/i.test(error.message)) return { conflict: true }
    return { error }
  }
  const { data, error } = await supabase.from('day_plans')
    .update({ plan, version: version + 1, updated_at: new Date().toISOString() })
    .eq('day', date).eq('version', version).select('version')
  if (error) return { error }
  if (!data?.length) return { conflict: true }
  return { ok: true, version: data[0].version }
}
