import { supabase } from './supabase'
import { mondayOf } from './dayPlanLogic'
import { rosterBoardLinks } from './pdData'
import * as store from './dayOpsStore'
import { activeRows } from './softDelete'

const missing = store.isMissingTable

// Everything the planner needs for one day. The PD task board members come from the app.
export async function loadDay(date) {
  const [slc, sched, roster, att, plan, attInc, safetyMembers, safetyInc] = await Promise.all([
    supabase.from('slc_schedule').select('week_start, data, created_at').eq('week_start', mondayOf(date)).order('created_at', { ascending: false }).limit(1),
    supabase.from('scenario_schedule').select('*').eq('date', date),
    supabase.from('pd_roster').select('*'),
    activeRows('attendance_members', f => { const q = supabase.from('attendance_members').select('id, name'); return f ? q.is('removed_at', null) : q }),
    supabase.from('day_plans').select('day, plan, version, updated_at').eq('day', date).limit(1),
    // Standing chips. Soft reads: a missing table just means no chips.
    store.softSelect(supabase, 'attendance_incidents', 'id, employee_id, type, points, date'),
    activeRows('safety_members', f => { const q = supabase.from('safety_members').select('id, name'); return f ? q.is('removed_at', null) : q }).then(r => (r.error ? [] : r.data || [])),
    store.softSelect(supabase, 'safety_incidents', 'employee_id, type'),
  ])
  const firstError = [slc, sched, att].find(r => r.error)?.error || null
  return {
    error: firstError,
    slc: slc.data?.[0] || null,
    schedule: sched.data || [],
    roster: roster.error ? [] : roster.data || [],
    attMembers: att.data || [],
    attIncidents: attInc,
    safetyMembers,
    safetyIncidents: safetyInc,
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

// Save with a version check (see dayOpsStore.js). Returns { ok, version } or { conflict: true } or { error }.
export const savePlan = (date, plan, version) => store.savePlan(supabase, date, plan, version)
// After a conflict: save my plan over whatever version is on the server now.
export const keepMine = (date, plan) => store.keepMine(supabase, date, plan)
// The row another person saved (for "Use theirs" and "Copy from"): { row } or { error }.
export const fetchPlanRow = date => store.fetchPlanRow(supabase, date)
export const logAttendance = row => store.logAttendance(supabase, row)
export const deleteAttendance = id => store.deleteRow(supabase, 'attendance_incidents', id)
