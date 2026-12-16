// Day Planner: who's working, who must be in, routes (truck + crew) and warnings.
// Pure logic, no React or network. People are keyed by their name on the SLC Calendar
// (lowercased), because the SLC is the only list of who works that day.
import { linkLeaderboard, cleanLeaderName } from './hqLogic.js'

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

// ---------- routes history ----------
// route_days -> crews per day, as SLC keys. Unmatched names (former staff) are dropped.
export function crewsOfDay(dayRow, match) {
  const seen = new Set(), crews = []
  for (const j of dayRow?.jobs || []) {
    const keys = [...new Set((j.c || []).map(c => match(c.n)).filter(Boolean))]
    if (!keys.length) continue
    const id = [...keys].sort().join('|')
    if (seen.has(id)) continue
    seen.add(id)
    crews.push(keys)
  }
  return crews
}
// Most recent same weekday (within 4 weeks, before `date`) that has routes.
export function lastSameWeekday(routeDays, date) {
  for (let w = 1; w <= 4; w++) {
    const d = addDays(date, -7 * w)
    const row = (routeDays || []).find(r => r.day === d && (r.jobs || []).length)
    if (row) return row
  }
  return null
}
// How often two people rode together in the 14 days before `date`.
export function pairCounts(routeDays, date, match) {
  const from = addDays(date, -14)
  const counts = new Map()
  for (const d of routeDays || []) {
    if (d.day < from || d.day >= date) continue
    for (const crew of crewsOfDay(d, match)) {
      for (let i = 0; i < crew.length; i++) for (let j = i + 1; j < crew.length; j++) {
        const k = [crew[i], crew[j]].sort().join('|')
        counts.set(k, (counts.get(k) || 0) + 1)
      }
    }
  }
  return counts
}

// ---------- building a plan ----------
let seq = 0
export const routeId = () => `r${Date.now().toString(36)}${(seq++).toString(36)}`
export const emptyRoute = () => ({ id: routeId(), truck: null, crew: [] })
export const placedKeys = plan => new Set((plan?.routes || []).flatMap(r => r.crew))

// Copy last same weekday: same crews where both still work that day. A crew that lost a
// partner is dropped and the person goes to the bench; solo routes stay solo.
export function copyRoutes(dayRow, people, match) {
  const working = new Set(people.map(p => p.key))
  const used = new Set()
  const routes = []
  for (const crew of crewsOfDay(dayRow, match)) {
    const keep = crew.filter(k => working.has(k) && !used.has(k))
    if (!keep.length) continue
    if (crew.length > 1 && keep.length === 1) continue // partner isn't in: bench
    keep.forEach(k => used.add(k))
    routes.push({ id: routeId(), truck: null, crew: keep })
  }
  return routes
}

// Give every route without a truck the lowest-numbered drivable truck nobody has.
export function fillTrucks(routes, trucks) {
  const taken = new Set(routes.map(r => r.truck).filter(Boolean))
  const free = trucks.filter(t => !t.down && !taken.has(t.id))
  return routes.map(r => (r.truck || !r.crew.length ? r : { ...r, truck: free.shift()?.id ?? null }))
}

// Who goes with whom. Higher is better.
export function pairScore(a, b, { counts, pdKeys }) {
  let s = 0
  if ((a.role === 'lead') !== (b.role === 'lead')) s += 2 // one lead + one crew member
  s -= 2 * (counts.get([a.key, b.key].sort().join('|')) || 0) // rode together lately: mix it up
  if (pdKeys.has(a.key) && pdKeys.has(b.key)) s -= 2 // spread the PD members out
  if (a.shift === b.shift) s += 1
  return s
}
const AUTO_ROLES = new Set(['lead', 'crew']) // ops and truck maintenance are placed by hand

// "Fill the gaps": never moves anyone already placed. Fills lone seats and empty routes,
// then adds routes until there are `target` of them, pairing from the bench.
export function fillGaps(plan, people, ctx, target) {
  const byKey = Object.fromEntries(people.map(p => [p.key, p]))
  const placed = placedKeys(plan)
  const bench = people.filter(p => !placed.has(p.key) && AUTO_ROLES.has(p.role))
  const take = p => bench.splice(bench.indexOf(p), 1)[0]
  const best = (a, pool) => pool
    .map(b => ({ b, s: pairScore(a, b, ctx) }))
    .sort((x, y) => y.s - x.s || x.b.name.localeCompare(y.b.name))[0]?.b || null
  // Crew members pick first so each one gets a lead when there are enough.
  const seedOrder = () => [...bench].sort((a, b) => (a.role === 'crew' ? 0 : 1) - (b.role === 'crew' ? 0 : 1) || a.name.localeCompare(b.name))
  const routes = plan.routes.map(r => ({ ...r, crew: [...r.crew] }))
  for (const r of routes) {
    if (r.crew.length === 1 && byKey[r.crew[0]]?.role !== 'ops' && bench.length) {
      const partner = best(byKey[r.crew[0]] || { key: r.crew[0], role: 'crew' }, bench)
      if (partner) r.crew.push(take(partner).key)
    }
  }
  const fillEmpty = r => {
    const seed = seedOrder()[0]
    if (!seed) return false
    take(seed)
    const partner = best(seed, bench)
    r.crew = partner ? [seed.key, take(partner).key] : [seed.key]
    return true
  }
  for (const r of routes) if (r.crew.length === 0) fillEmpty(r)
  while (routes.length < target && bench.length) {
    const r = emptyRoute()
    if (!fillEmpty(r)) break
    routes.push(r)
  }
  return { ...plan, routes }
}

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
// One fewer route: drop an empty route if there is one, otherwise the last route.
// Its people go back to the bench. Never goes below one route.
export function removeOneRoute(plan) {
  if (plan.routes.length <= 1) return plan
  let i = -1
  for (let j = plan.routes.length - 1; j >= 0; j--) if (plan.routes[j].crew.length === 0) { i = j; break }
  if (i < 0) i = plan.routes.length - 1
  return { ...plan, routes: plan.routes.filter((_, j) => j !== i) }
}
export const routeOf = (plan, key) => plan.routes.find(r => r.crew.includes(key)) || null

// ---------- warnings ----------
// Plain sentences. level: 'bad' (red, needs fixing) or 'warn' (amber, worth a look). Never blocks saving.
export function planWarnings(plan, { people, trucks, duties, hasSlc, dayName }) {
  const out = []
  const byKey = Object.fromEntries(people.map(p => [p.key, p]))
  const nameOf = k => (byKey[k] ? firstName(byKey[k].name) : titleCase(k))
  const truckById = Object.fromEntries(trucks.map(t => [t.id, t]))
  const routeName = (r, i) => (r.truck && truckById[r.truck] ? truckById[r.truck].name : `Route ${i + 1}`)
  const seen = {}
  plan.routes.forEach((r, i) => r.crew.forEach(k => { (seen[k] ||= []).push(i) }))
  for (const [k, idx] of Object.entries(seen)) {
    if (idx.length > 1) out.push({ level: 'warn', key: k, route: plan.routes[idx[1]].id, text: `${nameOf(k)} is on ${idx.length} routes` })
    if (hasSlc && !byKey[k]) out.push({ level: 'bad', key: k, route: plan.routes[idx[0]].id, text: `${nameOf(k)} isn't on the SLC for ${dayName}` })
  }
  const truckUse = {}
  plan.routes.forEach((r, i) => {
    const t = truckById[r.truck]
    if (r.truck) (truckUse[r.truck] ||= []).push(i)
    if (t?.down) out.push({ level: 'bad', route: r.id, text: `${t.name} can't drive${t.downWhy ? `: ${t.downWhy}` : ''}` })
    if (!r.truck && r.crew.length) out.push({ level: 'warn', route: r.id, text: `${routeName(r, i)} has no truck` })
    if (!r.crew.length) out.push({ level: 'warn', route: r.id, text: `${routeName(r, i)} has no crew` })
    else if (r.crew.length === 1 && byKey[r.crew[0]]?.role !== 'ops') out.push({ level: 'warn', route: r.id, key: r.crew[0], text: `${nameOf(r.crew[0])} is riding alone` })
  })
  for (const [id, idx] of Object.entries(truckUse)) {
    if (idx.length > 1) out.push({ level: 'bad', route: plan.routes[idx[1]].id, text: `${truckById[id]?.name || 'A truck'} is on ${idx.length} routes` })
  }
  // A 6:30 scenario or the Morning Meeting needs the person in early.
  for (const [k, tags] of Object.entries(duties?.byKey || {})) {
    const p = byKey[k]
    for (const t of tags) {
      if (!p) { if (hasSlc) out.push({ level: 'warn', key: k, text: `${titleCase(k)} has ${t.kind === 'mm' ? 'the Morning Meeting' : `a ${t.text}`} but isn't working ${dayName}` }); continue }
      if (isAfternoon(p.shift)) out.push({ level: 'warn', key: k, text: `${nameOf(k)} has ${t.kind === 'mm' ? 'the Morning Meeting' : `a ${t.text}`} but works ${p.shift}` })
    }
  }
  return out.sort((a, b) => (a.level === 'bad' ? 0 : 1) - (b.level === 'bad' ? 0 : 1))
}
export function titleCase(k) { return String(k).replace(/\b\w/g, c => c.toUpperCase()) }

// ---------- sharing ----------
export function shareText(plan, { date, people, trucks, duties }) {
  const byKey = Object.fromEntries(people.map(p => [p.key, p]))
  const nameOf = k => byKey[k]?.name || titleCase(k)
  const truckById = Object.fromEntries(trucks.map(t => [t.id, t]))
  const lines = [`${shortDay(date)} routes`]
  plan.routes.forEach((r, i) => {
    if (!r.crew.length) return
    lines.push(`${truckById[r.truck]?.name || `Route ${i + 1}`}: ${r.crew.map(nameOf).join(' + ')}`)
  })
  if (duties?.meetings.length) lines.push('', `Morning Meeting: ${duties.meetings.map(m => m.name).join(', ')}`)
  for (const s of duties?.scenarios || []) lines.push(`6:30 ${s.scenario}: ${s.trainer.name} with ${s.trainee.name}`)
  return lines.join('\n')
}
