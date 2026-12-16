import { supabase } from './supabase'
import { uid } from './store'
import { linkTaskMembers, toDayStr } from './hqLogic.js'

const missing = e => /does not exist|could not find the table|schema cache/i.test(e?.message || '')

export async function loadPdData() {
  const since = toDayStr(new Date(Date.now() - 120 * 86400000))
  const [roster, snaps, snapNow, sched, slc, att] = await Promise.all([
    supabase.from('pd_roster').select('*').order('sort'),
    // Every finished month (one row per month) plus the newest this-month snapshot.
    supabase.from('leaderboard_snapshots').select('period, period_date, entries, captured_at').eq('period', 'last_month').order('period_date', { ascending: false }).limit(400),
    supabase.from('leaderboard_snapshots').select('period, period_date, entries, captured_at').eq('period', 'this_month').order('period_date', { ascending: false }).order('captured_at', { ascending: false }).limit(1),
    supabase.from('scenario_schedule').select('*').gte('date', since),
    supabase.from('slc_schedule').select('week_start, data, created_at').order('week_start', { ascending: false }).order('created_at', { ascending: false }).limit(1),
    supabase.from('attendance_members').select('id, name'),
  ])
  return {
    rosterMissing: missing(roster.error),
    error: [roster, snaps, snapNow, sched, slc, att].find(r => r.error && !missing(r.error))?.error || null,
    roster: (roster.data || []).map(r => ({ ...r, attId: r.att_id, daysOff: r.days_off || [] })),
    snapshots: [...(snapNow.data || []), ...(snaps.data || [])],
    schedule: sched.data || [],
    slc: slc.data?.[0] || null,
    attMembers: att.data || [],
  }
}

export async function saveDaysOff(id, daysOff) {
  const { error } = await supabase.from('pd_roster').update({ days_off: daysOff }).eq('id', id)
  if (error) throw error
}

// Name on the SLC schedule -> works(dayIdx). "Tohi Heimuli" there is "Tohi Heimulli" on Attendance,
// so match full name first, then first name + first 4 letters of the last name.
export function slcLookup(slc, attMembers) {
  const norm = s => String(s).trim().toLowerCase().replace(/\s+/g, ' ')
  const rows = (slc?.data || []).map(r => ({ n: norm(r.name), shifts: r.shifts || [] }))
  const byAtt = {}
  for (const a of attMembers) {
    const n = norm(a.name)
    const [f, ...rest] = n.split(' ')
    const l = rest.join(' ')
    let row = rows.find(r => r.n === n)
    if (!row && l.length >= 4) {
      const near = rows.filter(r => { const [rf, ...rr] = r.n.split(' '); return rf === f && rr.join(' ').slice(0, 4) === l.slice(0, 4) })
      if (near.length === 1) row = near[0]
    }
    if (row) byAtt[a.id] = row.shifts
  }
  return (attId, idx) => (byAtt[attId] ? !!byAtt[attId][idx] : null)
}

// PD roster entry -> their card on the People Development task board (first names there).
export function rosterBoardLinks(roster, boardMembers) {
  const { byMember } = linkTaskMembers(boardMembers, roster.map(r => ({ id: r.id, name: r.name })))
  const boardIdFor = {}
  for (const [memberId, rosterId] of Object.entries(byMember)) boardIdFor[rosterId] ||= memberId
  const rosterIdFor = byMember // boardMemberId -> rosterId
  return { boardIdFor, rosterIdFor }
}

const label = s => (['BTL 3.3', 'Raffle BTL', 'Morning Meeting'].includes(s) ? s : `Scenario ${s}`)
const COLORS = ['#0EA5E9', '#8B5CF6', '#F59E0B', '#10B981', '#EF4444', '#EC4899']

// Write an approved plan exactly like the Scenarios tab does: schedule rows + a task per PD member.
// Returns { newMembers, newTasks, newSchedule } so the app can update without reloading.
export async function approvePlan({ scenarios, meetings }, { pdTeamId, boardIdFor, nameOf }) {
  const newMembers = []
  const boardFor = { ...boardIdFor }
  const needed = [...new Map([...scenarios, ...meetings].map(x => [x.pd.id, x.pd])).values()]
  for (const r of needed) {
    if (boardFor[r.id]) continue
    // First time this PD member gets work: add them to the People Development board.
    const m = { id: uid(), name: r.name.split(' ')[0], color: COLORS[newMembers.length % COLORS.length], team_id: pdTeamId }
    const { error } = await supabase.from('members').insert(m)
    if (error) throw error
    newMembers.push(m); boardFor[r.id] = m.id
  }
  const rows = [
    ...scenarios.map(s => ({ id: uid(), member_id: s.trainee.attId, scenario: s.scenario, date: s.date, assignee_id: boardFor[s.pd.id], assignee2_id: null })),
    ...meetings.map(m => ({ id: uid(), member_id: m.pd.attId, scenario: 'Morning Meeting', date: m.date, assignee_id: boardFor[m.pd.id], assignee2_id: null })),
  ]
  const tasks = [
    ...scenarios.map(s => ({
      id: uid(), name: `${label(s.scenario)} — ${nameOf(s.trainee.attId) || s.trainee.name}`,
      description: [...(s.trainee.redFlags || []).map(f => f.text), ...(s.trainee.issues || []).slice(0, 2).map(i => i.text)].join('\n'),
      member_id: boardFor[s.pd.id], days: [s.date], priority: null, due_date: null, reminder_time: null,
    })),
    ...meetings.map(m => ({
      id: uid(), name: 'Morning Meeting Training', description: '',
      member_id: boardFor[m.pd.id], days: [m.date], priority: null, due_date: null, reminder_time: null,
    })),
  ]
  const { error: sErr } = await supabase.from('scenario_schedule').insert(rows)
  if (sErr) throw sErr
  const { error: tErr } = await supabase.from('tasks').insert(tasks)
  if (tErr) throw new Error(`Scheduled, but the PD board tasks didn't save: ${tErr.message}`)
  return { newMembers, newTasks: tasks, newSchedule: rows }
}

// Day Planner rows for a week (for "Discard week"). Missing table = none.
export async function loadWeekDayPlans(from, to) {
  const { data, error } = await supabase.from('day_plans').select('day, plan, version').gte('day', from).lte('day', to)
  return error ? [] : data || []
}

// Removes a week's plan everywhere: scenario schedule rows, their People Development board tasks
// (with check-offs), and Day Planner teams (emptied, since plans can't be deleted).
// items = weekPlanItems(...). Returns what was removed.
export async function discardWeek(items) {
  const taskIds = items.tasks.map(t => t.id)
  if (taskIds.length) {
    const { error: cErr } = await supabase.from('completions').delete().in('task_id', taskIds)
    if (cErr) throw cErr
    const { error: tErr } = await supabase.from('tasks').delete().in('id', taskIds)
    if (tErr) throw tErr
  }
  const schedIds = items.schedule.map(s => s.id)
  if (schedIds.length) {
    const { error } = await supabase.from('scenario_schedule').delete().in('id', schedIds)
    if (error) throw new Error(`Removed the board tasks, but not the schedule: ${error.message}`)
  }
  for (const p of items.dayPlans) {
    // Bumping the version makes anyone with the old plan open get "someone else changed this".
    const { error } = await supabase.from('day_plans').update({ plan: { v: 2, routes: [] }, version: (p.version || 0) + 1, updated_at: new Date().toISOString() }).eq('day', p.day)
    if (error) throw new Error(`Removed the scenarios, but not the Day Planner teams: ${error.message}`)
  }
  return { schedule: schedIds.length, tasks: taskIds.length, dayPlans: items.dayPlans.length }
}

// Remove one scheduled scenario or morning meeting, plus its task(s) on the PD board.
export async function removeScheduled(row, taskIds) {
  if (taskIds.length) {
    const { error: cErr } = await supabase.from('completions').delete().in('task_id', taskIds)
    if (cErr) throw cErr
    const { error: tErr } = await supabase.from('tasks').delete().in('id', taskIds)
    if (tErr) throw tErr
  }
  const { error } = await supabase.from('scenario_schedule').delete().eq('id', row.id)
  if (error) throw error
}
