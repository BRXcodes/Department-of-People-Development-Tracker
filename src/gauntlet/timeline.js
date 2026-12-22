// Day timeline of a plan: what each truck is doing at every minute (pure, no React). Input is an evaluate() result.
import { project } from './mapLogic.js'
import { SHOP_CITY } from './data.js'
/**
 * Blocks per truck, in order. Kinds: 'drive' (from/to city), 'idle' (a truck waiting for the curveball clock), 'wait' (early for a window),
 * 'service' (at a job; carries the window and the minutes late), 'dump' (a trip to the dump). `marks` holds mid-job dump trips
 * (a job bigger than a truck), drawn as a diamond on the job. Times are minutes since midnight.
 * Returns { start, end, shiftEnd, ticks, rows: [{ teamId, name, blocks, marks, finish, overtime, late, wait }] }.
 */
export function buildTimeline(scenario, result) {
  const start = scenario.startMin ?? 480
  const shiftEnd = scenario.shiftEnd ?? 1080
  const rows = (result?.teams || []).map(tr => {
    const team = scenario.teams.find(t => t.id === tr.teamId)
    const blocks = [], marks = []
    let cur = start, at = scenario.shop?.city ?? SHOP_CITY
    const driveTo = (to, arrive, driveMin) => {
      const leaveAt = Math.max(cur, arrive - (driveMin || 0))
      if (leaveAt > cur) blocks.push({ kind: 'idle', from: cur, to: leaveAt })
      if (arrive > leaveAt) blocks.push({ kind: 'drive', from: leaveAt, to: arrive, fromCity: at, toCity: to })
    }
    for (const s of tr.stops || []) {
      if (s.kind === 'job') {
        const job = scenario.jobs.find(j => j.id === s.jobId)
        driveTo(s.city, s.arrive, s.driveMin)
        if (s.wait > 0) blocks.push({ kind: 'wait', from: s.arrive, to: s.arrive + s.wait, city: s.city, jobId: s.jobId })
        blocks.push({
          kind: 'service', from: s.start ?? s.arrive + (s.wait || 0), to: s.depart, city: s.city, jobId: s.jobId, late: s.late || 0,
          window: job?.window || null, label: job ? `${job.city} ${job.sizeLabel || ''}`.trim() : s.city,
        })
        cur = s.depart; at = s.city
      } else if (s.midJob) {
        marks.push({ kind: 'mid', at: s.arrive, jobId: s.jobId, city: s.city })
      } else {
        driveTo(s.city, s.arrive, s.driveMin)
        blocks.push({ kind: 'dump', from: s.arrive, to: s.depart, city: s.city, name: s.name })
        cur = s.depart; at = s.city
      }
    }
    if ((tr.stops || []).length && tr.finish > cur) {
      blocks.push({ kind: 'drive', from: cur, to: tr.finish, fromCity: at, toCity: scenario.shop?.city ?? SHOP_CITY, home: true })
    }
    const late = blocks.filter(b => b.kind === 'service').reduce((n, b) => n + b.late, 0)
    return { teamId: tr.teamId, name: team?.name || tr.teamId, blocks, marks, finish: (tr.stops || []).length ? tr.finish : start, overtime: tr.overtime || 0, late, wait: tr.wait || 0 }
  })
  const lastFinish = Math.max(shiftEnd, ...rows.map(r => r.finish))
  const end = Math.ceil(lastFinish / 60) * 60
  const first = Math.floor(start / 60) * 60
  const ticks = []
  for (let t = first; t <= end; t += 60) ticks.push(t)
  return { start: first, end, shiftEnd, ticks, rows }
}
/** "Truck 2, Draper, 10:12 to 10:47, waited 12 minutes": the spoken form of a block. */
export function blockLabel(row, b, fmt) {
  const span = `${fmt(b.from)} to ${fmt(b.to)}`
  if (b.kind === 'service') return `${row.name}, ${b.label}, ${span}${b.late > 0 ? `, ${b.late} minutes late` : ''}`
  if (b.kind === 'wait') return `${row.name}, waiting in ${b.city}, ${span}, ${b.to - b.from} minutes`
  if (b.kind === 'dump') return `${row.name}, dump trip, ${span}`
  if (b.kind === 'idle') return `${row.name}, not moving yet, ${span}`
  return `${row.name}, driving ${b.home ? 'back to the shop' : `to ${b.toCity}`}, ${span}`
}
/** Where one truck is at `clock`: { x, y, city, state: 'away'|'drive'|'at'|'home', jobId? } (x, y in map units). */
export function truckAt(row, scenario, clock) {
  const shop = scenario.shop?.city ?? SHOP_CITY
  const pt = c => project(c) || project(shop)
  const first = row.blocks[0]
  if (!first || clock < first.from) { const p = pt(shop); return { x: p[0], y: p[1], city: shop, state: 'home' } }
  for (const b of row.blocks) {
    if (clock < b.from || clock >= b.to) continue
    if (b.kind === 'drive') {
      const a = pt(b.fromCity), z = pt(b.toCity), f = (clock - b.from) / Math.max(1, b.to - b.from)
      return { x: a[0] + (z[0] - a[0]) * f, y: a[1] + (z[1] - a[1]) * f, city: b.toCity, state: 'drive' }
    }
    const p = pt(b.kind === 'idle' ? shop : b.city), s = b.kind === 'idle' ? 'home' : 'at'
    return { x: p[0], y: p[1], city: b.kind === 'idle' ? shop : b.city, state: s, jobId: b.jobId }
  }
  const p = pt(shop)
  return { x: p[0], y: p[1], city: shop, state: 'home' }
}
/** Job ids already finished (depart <= clock) and the one being worked on at `clock`, over all trucks. */
export function progressAt(tl, clock) {
  const done = new Set(); let now = new Set()
  for (const r of tl.rows) for (const b of r.blocks) {
    if (b.kind !== 'service') continue
    if (b.to <= clock) done.add(b.jobId); else if (b.from <= clock) now.add(b.jobId)
  }
  return { done, now }
}
/** Stop times a stepper walks through (every service start and end across trucks), sorted and unique. */
export function stepTimes(tl) {
  const t = new Set([tl.start])
  for (const r of tl.rows) { for (const b of r.blocks) { if (b.kind === 'service' || b.kind === 'dump') { t.add(b.from); t.add(b.to) } } t.add(r.finish) }
  return [...t].sort((a, b) => a - b)
}
