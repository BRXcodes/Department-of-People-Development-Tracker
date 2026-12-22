// Day Planner: who's working, who must be in, routes (truck + crew) and warnings.
// Pure logic, no React or network. People are keyed by their name on the SLC Calendar
// (lowercased), because the SLC is the only list of who works that day.
import { linkLeaderboard, cleanLeaderName } from './hqLogic.js'
import { SENIORS, ATT_RED, CLIP_LIMIT, attPoints, clipMax, worstClipType, clipLabel, matchSafetyMember } from './dayOpsRules.js'

export const norm = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
const pad = n => String(n).padStart(2, '0')
export const dayStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const parse = s => new Date(s + 'T12:00:00')
export const dayIndex = s => (parse(s).getDay() + 6) % 7 // 0 = Monday, like the SLC Calendar
export function mondayOf(s) { const d = parse(s); d.setDate(d.getDate() - dayIndex(s)); return dayStr(d) }
export function addDays(s, n) { const d = parse(s); d.setDate(d.getDate() + n); return dayStr(d) }
export const weekdayName = s => parse(s).toLocaleDateString('en-US', { weekday: 'long' })
export const shortDay = s => parse(s).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
export const firstName = name => String(name).split(' ')[0]

// ---------- shifts ----------
// SLC shift name -> role. Matched loosely: the calendar has "Truck Maitenence" (sic) and times like "8:00 Start time".
export function shiftRole(shift) {
  const s = norm(shift)
  if (!s) return null
  if (/truck mai/.test(s)) return 'maint'
  if (/\bops\b/.test(s)) return 'ops'
  if (/lead/.test(s)) return 'lead'
  if (/crew|start time|scenario/.test(s)) return 'crew'
  return 'other'
}
// Senior crew, marked with a Senior tag in the planner. The list lives in dayOpsRules.js (one constant).
export { SENIORS }
export function seniorKeys(match) { return new Set(SENIORS.map(n => match(n)).filter(Boolean)) }
export const ROLE_LABEL = { lead: 'Lead', crew: 'Crew', ops: 'Ops', maint: 'Truck Maint', other: 'Other' }
export const isAfternoon = shift => /afternoon|2nd shift/i.test(String(shift || ''))

// The SLC row for the week containing `date` (newest import wins).
export function pickSlcWeek(rows, date) {
  const monday = mondayOf(date)
  return [...(rows || [])].filter(r => String(r.week_start).slice(0, 10) === monday)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] || null
}

// Everyone with a shift that day: [{ key, name, shift, role }], sorted by name.
export function workingPeople(slcRow, date) {
  if (!slcRow) return []
  const i = dayIndex(date)
  return (slcRow.data || [])
    .filter(p => p.shifts?.[i])
    .map(p => ({ key: norm(p.name), name: p.name.trim(), shift: p.shifts[i], role: shiftRole(p.shifts[i]) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
export function offCount(slcRow, date) {
  if (!slcRow) return 0
  const i = dayIndex(date)
  return (slcRow.data || []).filter(p => !p.shifts?.[i]).length
}

// Any name (attendance, ops route crew, PD roster) -> SLC person key, or null.
// Same matching as the rest of the app: exact, first name + 3 letters, unique first name, nickname.
export function makeMatcher(people) {
  const cache = new Map()
  const att = people.map(p => ({ id: p.key, name: p.name }))
  return name => {
    if (!name) return null
    if (cache.has(name)) return cache.get(name)
    const [first, ...rest] = String(name).trim().split(/\s+/)
    const clean = cleanLeaderName(first, rest.join(' '))
    const [f, ...r] = clean.split(' ')
    const { byEntry } = linkLeaderboard([{ serviceResourceId: 'x', firstName: f, lastName: r.join(' ') }], att)
    const key = byEntry.x || null
    cache.set(name, key)
    return key
  }
}

// ---------- duties ----------
// scenario_schedule rows for the day -> who must be in and why.
// resolveAtt(attId) / resolveBoard(boardMemberId) return a name. match(name) -> SLC key.
// Returns { meetings: [{ key, name }], scenarios: [{ scenario, trainer, trainee }], byKey: { key: [tag] } }
export function dayDuties(rows, { resolveAtt, resolveBoard, match }) {
  const meetings = [], scenarios = [], byKey = {}
  const tag = (key, t) => { if (key) (byKey[key] ||= []).push(t) }
  const who = name => ({ key: name ? match(name) : null, name: name || 'Someone' })
  for (const r of rows || []) {
    if (r.scenario === 'Morning Meeting') {
      // For a Morning Meeting row, member_id is the PD member leading it.
      const p = who(resolveAtt(r.member_id) || resolveBoard(r.assignee_id))
      meetings.push(p)
      tag(p.key, { kind: 'mm', text: 'Morning Meeting' })
    } else {
      const trainee = who(resolveAtt(r.member_id))
      const trainer = who(resolveBoard(r.assignee_id))
      const label = /^\d/.test(r.scenario) ? `Scenario ${r.scenario}` : r.scenario
      scenarios.push({ scenario: label, trainer, trainee })
      tag(trainer.key, { kind: 'trainer', text: `6:30 ${label}`, with: firstName(trainee.name) })
      tag(trainee.key, { kind: 'trainee', text: `6:30 ${label}`, with: firstName(trainer.name) })
    }
  }
  return { meetings, scenarios, byKey }
}

// ---------- teams ----------
// A team runs one zone for the day. Names number themselves per zone: SLC1, SLC2, OG1...
export const ZONES = [
  { key: 'SLC', label: 'Salt Lake City' },
  { key: 'OG', label: 'Ogden' },
  { key: 'PC', label: 'Park City' },
  { key: 'UC', label: 'Utah County' },
]
let seq = 0
export const routeId = () => `r${Date.now().toString(36)}${(seq++).toString(36)}`
export const newTeam = zone => ({ id: routeId(), zone, trucks: 1, crew: [] })
export const placedKeys = plan => new Set((plan?.routes || []).flatMap(r => r.crew))
// id -> "SLC1". Teams saved before zones existed are "Team 1", "Team 2"...
export function teamNames(routes) {
  const n = {}, out = {}
  for (const r of routes || []) {
    const z = r.zone || 'Team'
    n[z] = (n[z] || 0) + 1
    out[r.id] = r.zone ? `${z}${n[z]}` : `Team ${n[z]}`
  }
  return out
}
export function addTeam(plan, zone) { return { ...plan, routes: [...plan.routes, newTeam(zone)] } }
export function removeTeam(plan, id) { return { ...plan, routes: plan.routes.filter(r => r.id !== id) } }
export function setTeam(plan, id, patch) { return { ...plan, routes: plan.routes.map(r => (r.id === id ? { ...r, ...patch } : r)) } }

// Move a person onto a route (off any other route). seat = index to put them at, or undefined to append.
export function placePerson(plan, key, toRouteId) {
  const routes = plan.routes.map(r => ({ ...r, crew: r.crew.filter(k => k !== key) }))
  const to = routes.find(r => r.id === toRouteId)
  if (to) to.crew.push(key)
  return { ...plan, routes }
}
export function benchPerson(plan, key) {
  return { ...plan, routes: plan.routes.map(r => ({ ...r, crew: r.crew.filter(k => k !== key) })) }
}
// Swap two people (either may be on the bench: routeOf returns null).
export function swapPeople(plan, a, b) {
  return {
    ...plan,
    routes: plan.routes.map(r => ({ ...r, crew: r.crew.map(k => (k === a ? b : k === b ? a : k)) })),
  }
}
// Put `key` in the seat `old` is in (old goes to the bench). key leaves any other route.
export function replaceSeat(plan, old, key) {
  return {
    ...plan,
    routes: plan.routes.map(r => ({ ...r, crew: r.crew.filter(k => k !== key).map(k => (k === old ? key : k)) })),
  }
}
export const routeOf = (plan, key) => plan.routes.find(r => r.crew.includes(key)) || null

// ---------- warnings ----------
// Plain sentences. level: 'bad' (red) or 'warn' (amber). Never blocks saving.
export function planWarnings(plan, { people, duties, hasSlc, dayName, standing = {} }) {
  const out = []
  const byKey = Object.fromEntries(people.map(p => [p.key, p]))
  const nameOf = k => (byKey[k] ? firstName(byKey[k].name) : titleCase(k))
  const names = teamNames(plan.routes)
  const seen = {}
  plan.routes.forEach(r => r.crew.forEach(k => { (seen[k] ||= []).push(r.id) }))
  for (const [k, ids] of Object.entries(seen)) {
    if (ids.length > 1) out.push({ level: 'warn', key: k, route: ids[1], text: `${nameOf(k)} is on ${ids.map(id => names[id]).join(' and ')}` })
    if (hasSlc && !byKey[k]) out.push({ level: 'bad', key: k, route: ids[0], text: `${nameOf(k)} isn't on the SLC for ${dayName}` })
  }
  for (const r of plan.routes) if (!r.crew.length) out.push({ level: 'warn', route: r.id, text: `${names[r.id]} has nobody on it` })
  // A 6:30 scenario or the Morning Meeting needs the person in early.
  for (const [k, tags] of Object.entries(duties?.byKey || {})) {
    const p = byKey[k]
    for (const t of tags) {
      const what = t.kind === 'mm' ? 'the Morning Meeting' : `a ${t.text}`
      if (!p) { if (hasSlc) out.push({ level: 'warn', key: k, text: `${titleCase(k)} has ${what} but isn't working ${dayName}` }); continue }
      if (isAfternoon(p.shift)) out.push({ level: 'warn', key: k, text: `${nameOf(k)} has ${what} but works ${p.shift}` })
    }
  }
  // Called out but still placed on a team.
  const called = calledSet(plan)
  for (const [k, ids] of Object.entries(seen)) {
    if (called.has(k)) out.push({ level: 'warn', key: k, route: ids[0], text: `${nameOf(k)} called out but is on ${names[ids[0]]}` })
  }
  // Risk checks need the SLC (otherwise nobody is "known").
  if (hasSlc) {
    for (const r of plan.routes) {
      const known = r.crew.map(k => byKey[k]).filter(Boolean)
      if (known.length && !known.some(p => p.role === 'lead' || p.senior)) {
        out.push({ level: 'warn', route: r.id, text: `${names[r.id]} has no Lead or Senior` })
      }
      for (const k of r.crew) {
        const st = standing[k]
        if (!st || !byKey[k]) continue
        if (st.clipMax >= CLIP_LIMIT) out.push({ level: 'bad', key: k, route: r.id, text: `${nameOf(k)} is at ${CLIP_LIMIT} clips` })
        else if (st.clipMax === CLIP_LIMIT - 1) out.push({ level: 'warn', key: k, route: r.id, text: `${nameOf(k)} has ${st.clipMax} of ${CLIP_LIMIT} ${st.clipType ? clipLabel(st.clipType).toLowerCase() : 'safety'} clips and is on ${names[r.id]}` })
        if (st.attPts >= ATT_RED) out.push({ level: 'warn', key: k, route: r.id, text: `${nameOf(k)} is Critical on attendance (${st.attPts} pts)` })
      }
    }
  }
  return out.sort((a, b) => (a.level === 'bad' ? 0 : 1) - (b.level === 'bad' ? 0 : 1))
}
// ---------- call-outs (plan.called = keys of people who called out; missing means none) ----------
export const calledSet = plan => new Set(plan?.called || [])
export function markCalledOut(plan, key) {
  const called = plan.called || []
  return { ...plan, called: called.includes(key) ? called : [...called, key] }
}
export function unmarkCalledOut(plan, key) {
  return { ...plan, called: (plan.called || []).filter(k => k !== key) }
}
// ---------- standing (attendance points and clips per SLC person) ----------
// Returns { attByKey: { key: attendanceMember }, standing: { key: { attPts, clipMax, clipType, attId } } }.
// Names are matched with `match` (name -> SLC key). A person with no attendance row has no entry.
export function buildStanding({ attMembers = [], attIncidents = [], safetyMembers = [], safetyIncidents = [], match }) {
  const attByKey = {}, standing = {}
  for (const m of attMembers) {
    const k = match(m.name)
    if (!k || attByKey[k]) continue
    attByKey[k] = m
    const clips = (() => {
      const sm = matchSafetyMember(m, safetyMembers)
      return sm ? safetyIncidents.filter(i => i.employee_id === sm.id) : []
    })()
    standing[k] = {
      attId: m.id,
      attPts: attPoints(attIncidents.filter(i => i.employee_id === m.id)),
      clipMax: clipMax(clips),
      clipType: worstClipType(clips),
    }
  }
  return { attByKey, standing }
}
// ---------- copy from another day ----------
// Keep the teams (zone, trucks) and the people who are working today. Everyone else is dropped by name.
export function copyPlan(oldPlan, people) {
  const here = new Set(people.map(p => p.key))
  const seen = new Set(), dropped = []
  const routes = (oldPlan?.routes || []).map(r => ({
    id: routeId(), zone: r.zone, trucks: r.trucks === 2 ? 2 : 1,
    crew: (r.crew || []).filter(k => {
      if (seen.has(k)) return false
      seen.add(k)
      if (here.has(k)) return true
      dropped.push(titleCase(k))
      return false
    }),
  }))
  return { plan: { v: 2, routes, called: [] }, dropped }
}
export function titleCase(k) { return String(k).replace(/\b\w/g, c => c.toUpperCase()) }

// ---------- sharing ----------
export function shareText(plan, { date, people, duties }) {
  const byKey = Object.fromEntries(people.map(p => [p.key, p]))
  const nameOf = k => byKey[k]?.name || titleCase(k)
  const names = teamNames(plan.routes)
  const lines = [`${shortDay(date)} teams`]
  for (const r of plan.routes) {
    if (!r.crew.length) continue
    lines.push(`${names[r.id]}${r.trucks === 2 ? ' (2 trucks)' : ''}: ${r.crew.map(nameOf).join(' + ')}`)
  }
  const out = (plan.called || []).map(nameOf)
  if (out.length) lines.push('', `Out: ${out.join(', ')}`)
  if (duties?.meetings.length) lines.push('', `Morning Meeting: ${duties.meetings.map(m => m.name).join(', ')}`)
  for (const s of duties?.scenarios || []) lines.push(`6:30 ${s.scenario}: ${s.trainer.name} with ${s.trainee.name}`)
  return lines.join('\n')
}
