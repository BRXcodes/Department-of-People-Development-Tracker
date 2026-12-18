// Coaching: up to 3 plain-language lines comparing the player's plan with the best plan.
// Diffing against the solver's plan is noise on a full day, so the lines come from the biggest single changes
// the player could have made to their own plan (each measured on its own, on different jobs).
import { compile, evalRoute, planToIdx, evaluate } from './engine.js'
import { driveMinutes, NORTH_CITIES, SOUTH_CITIES } from './data.js'
import { LESSON_TITLES } from './generate.js'
import { windowLabel } from './format.js'

const sum = a => a.reduce((x, y) => x + y, 0)

/** One-sentence intro tip for a lesson (1-4), or null. */
export function lessonTip(n) {
  return LESSON_TITLES[n]?.tip ?? null
}

/** One unambiguous name per job: "the 1/4 in Sandy", plus the window or a number when two jobs would read the same. */
export function jobLabels(scenario) {
  const base = scenario.jobs.map(j => `the ${j.curveball ? 'new ' : ''}${j.sizeLabel ? j.sizeLabel + ' ' : 'job '}in ${j.city}`)
  const count = new Map()
  base.forEach(b => count.set(b, (count.get(b) || 0) + 1))
  const withWin = base.map((b, i) => (count.get(b) > 1 && scenario.jobs[i].window ? `${b} (${windowLabel(scenario.jobs[i].window)})` : b))
  const count2 = new Map(), seen = new Map()
  withWin.forEach(b => count2.set(b, (count2.get(b) || 0) + 1))
  return withWin.map(b => {
    if (count2.get(b) < 2) return b
    const k = (seen.get(b) || 0) + 1
    seen.set(b, k)
    return b.endsWith(')') ? `${b.slice(0, -1)}, #${k})` : `${b} (#${k})`
  })
}
const gainText = eff => {
  if (eff.lateFixed > 0) return `fixes ${eff.lateFixed} min of lateness`
  if (eff.dumpsSaved > 0) return `saves ${eff.minutesSaved} min (including ${eff.dumpsSaved === 1 ? 'one dump trip' : eff.dumpsSaved + ' dump trips'})`
  if (eff.dumpsSaved < 0) return `adds ${-eff.dumpsSaved === 1 ? 'a dump trip' : -eff.dumpsSaved + ' dump trips'} but saves ${eff.minutesSaved} min net`
  return `saves ${eff.minutesSaved} min`
}
/**
 * Up to `max` single changes to the player's plan. Each is measured against the player's ORIGINAL plan on its own
 * (never against a plan already changed by another line), touches different jobs from the others, prefers different
 * trucks, saves at least 3 min (or fixes lateness), and is listed by saving, largest first.
 */
function fixes(ctx, start, max = 3) {
  const routes = start.map(r => [...r])
  const ev = (seq, detail = false) => evalRoute(ctx, seq, null, detail)
  const costs = routes.map(r => ev(r))
  const lab = jobLabels(ctx.sc)
  const name = t => ctx.sc.teams[t].name, city = j => ctx.sc.jobs[j].city
  const cands = []
  const consider = (a, na, b, nb, desc) => {
    const gain = costs[a] + (b === a ? 0 : costs[b]) - ev(na) - (b === a ? 0 : ev(nb))
    if (gain > 0.5) cands.push({ gain, a, na, b, nb, desc })
  }
  for (let a = 0; a < routes.length; a++) for (let i = 0; i < routes[a].length; i++) {
    const j = routes[a][i], ra = routes[a].slice(0, i).concat(routes[a].slice(i + 1))
    for (let b = 0; b < routes.length; b++) {
      const base = b === a ? ra : routes[b]
      for (let p = 0; p <= base.length; p++) {
        if (a === b && p === i) continue
        const nb = base.slice(0, p).concat(j, base.slice(p))
        if (a === b) consider(a, nb, a, nb, { kind: 'reorder', j, from: a, to: a, pos: p, after: p > 0 ? base[p - 1] : null })
        else consider(a, ra, b, nb, { kind: 'move', j, from: a, to: b, pos: p })
      }
    }
    for (let b = a + 1; b < routes.length; b++) for (let k = 0; k < routes[b].length; k++) {
      const na = routes[a].slice(), nb = routes[b].slice()
      na[i] = routes[b][k]; nb[k] = j
      consider(a, na, b, nb, { kind: 'swap', j, j2: routes[b][k], from: a, to: b })
    }
  }
  const KIND = { move: 0, swap: 1, reorder: 2 }
  cands.sort((x, y) => y.gain - x.gain || KIND[x.desc.kind] - KIND[y.desc.kind] || x.desc.j - y.desc.j || (x.desc.j2 ?? -1) - (y.desc.j2 ?? -1) || x.desc.pos - y.desc.pos)
  const effectOf = c => {
    const before = [ev(routes[c.a], true), c.a === c.b ? null : ev(routes[c.b], true)].filter(Boolean)
    const after = [ev(c.na, true), c.a === c.b ? null : ev(c.nb, true)].filter(Boolean)
    const delta = k => sum(before.map(x => x[k])) - sum(after.map(x => x[k]))
    return { minutesSaved: Math.round(delta('minutes')), lateFixed: Math.round(delta('late')), dumpsSaved: delta('dumps') }
  }
  const worthIt = new Map()
  const usable = c => { // saves 3+ min, or fixes lateness
    if (!worthIt.has(c)) { const e = effectOf(c); worthIt.set(c, e.minutesSaved >= 3 || e.lateFixed > 0 ? e : null) }
    return worthIt.get(c)
  }
  const chosen = [], usedJobs = new Set(), usedTeams = new Set(), usedMoves = new Set() // same kind of change between the same trucks is shown once
  while (chosen.length < max) {
    let top = null, apart = null
    for (const c of cands) {
      if (top && c.gain < 0.6 * top.gain) break
      if ([c.desc.j, c.desc.j2].some(x => x !== undefined && usedJobs.has(x)) || usedMoves.has(`${c.desc.kind}|${c.a}|${c.b}`) || !usable(c)) continue
      if (!top) top = c
      if (!usedTeams.has(c.a) && !usedTeams.has(c.b)) { apart = c; break }
    }
    const pick = apart || top
    if (!pick) break
    chosen.push(pick)
    for (const x of [pick.desc.j, pick.desc.j2]) if (x !== undefined) usedJobs.add(x)
    usedTeams.add(pick.a); usedTeams.add(pick.b); usedMoves.add(`${pick.desc.kind}|${pick.a}|${pick.b}`)
  }
  chosen.sort((x, y) => y.gain - x.gain)
  const items = chosen.map(c => {
    const { desc, a, b } = c, eff = usable(c)
    const near = desc.kind === 'move' ? nearest(ctx, c.nb, desc.j) : null
    const receiver = near && near.dt === 0 ? ` (${name(b)} already works in ${city(near.x)})`
      : near && near.dt <= 25 ? ` (${name(b)} already stops in ${city(near.x)}, ${near.dt} min away)` : ''
    const gain = gainText(eff)
    let text
    if (desc.kind === 'move') text = `Move ${lab[desc.j]} from ${name(a)} to ${name(b)}${receiver}: ${gain}.`
    else if (desc.kind === 'swap') text = `Swap ${lab[desc.j]} (${name(a)}) with ${lab[desc.j2]} (${name(b)}): ${gain}.`
    else text = `On ${name(a)}, do ${lab[desc.j]} ${desc.after === null ? 'first' : 'after ' + lab[desc.after]}: ${gain}.`
    return {
      ...desc, ...eff, text, jobId: ctx.jobIds[desc.j], jobId2: desc.j2 === undefined ? undefined : ctx.jobIds[desc.j2],
      fromTeamId: ctx.teamIds[a], toTeamId: ctx.teamIds[b], gain: c.gain,
    }
  })
  return { items }
}
function nearest(ctx, seq, j) {
  let best = null
  for (const x of seq) {
    if (x === j) continue
    const dt = driveMinutes(ctx.sc.jobs[x].city, ctx.sc.jobs[j].city)
    if (!best || dt < best.dt) best = { x, dt }
  }
  return best
}
const signed = n => (n > 0 ? '+' : n < 0 ? '-' : '') + Math.abs(n)
/** The exact parts of `over`, in minutes (they add up to the player's minutes minus the best plan's minutes). */
function partsText(player, best) {
  const p = player.totals, b = best.totals
  return [['driving', p.drive - b.drive], ['dump trips', p.dumpMin - b.dumpMin], ['waiting', p.wait - b.wait], ['overtime', 2 * (p.overtime - b.overtime)]]
    .filter(([, v]) => v !== 0).map(([k, v]) => `${signed(v)} min of ${k}`).join(', ')
}
function lessonLines(scenario, player, best, n, lab) {
  const lines = []
  const idx = id => scenario.jobs.findIndex(j => j.id === id)
  const cityOf = id => scenario.jobs[idx(id)].city
  if (n === 1) {
    const mixed = []
    for (const t of player.teams) {
      const north = t.jobIds.map(cityOf).filter(c => NORTH_CITIES.includes(c))
      const south = t.jobIds.map(cityOf).filter(c => SOUTH_CITIES.includes(c))
      if (north.length && south.length) mixed.push(`${t.name} mixes ${north.join(', ')} (north) with ${south.join(', ')} (south).`)
    }
    if (mixed.length) lines.push(`${mixed.join(' ')} Give each truck one side of the valley.`)
  }
  if (n === 3) {
    // only advise when the best plan really waits less than this plan does at that stop
    const bestWait = best.result?.totals?.wait ?? 0
    for (const t of player.teams) {
      const w = t.stops.find(s => s.kind === 'job' && s.wait >= 20 && s.wait - bestWait >= 20)
      if (w) lines.push(`${t.name} arrives at ${lab[idx(w.jobId)]} ${w.wait} min before its window opens and waits. ${bestWait > 0 ? `The best plan waits ${bestWait} min in total` : 'The best plan never waits'}: do a job that is already open first.`)
    }
  }
  if (n === 4 || n === undefined) {
    if (player.totals.dumps > best.result.totals.dumps) {
      lines.push(`You made ${player.totals.dumps} dump trips and the best plan makes ${best.result.totals.dumps}. Each dump costs the drive to West Valley City plus 20 min, so group jobs so trucks dump as seldom as possible.`)
    }
  }
  for (const t of player.teams) for (const s of t.stops) {
    if (s.kind === 'job' && s.late > 0) lines.push(`${t.name} reaches ${lab[idx(s.jobId)]} ${s.late} min after its window closes.`)
  }
  return lines
}
function bestRoutesText(scenario, best, lab) {
  const idx = id => scenario.jobs.findIndex(j => j.id === id)
  const parts = best.result.teams.filter(t => t.jobCount > 0).map(t => `${t.name}: ${t.jobIds.map(id => lab[idx(id)].replace(/^the /, '')).join(', then ')}`)
  return parts.length ? `Best plan: ${parts.join('. ')}.` : null
}
/**
 * Coaching for a locked-in plan.
 * best = { plan, result, cost, kind } from generate()/solveScenario(). Returns
 * { lines: [up to 3 strings], items: [structured fixes], over, remaining, tip }.
 * Each item is a change to the player's own plan, measured on its own (items[].minutesSaved is exact), and carries
 * job ids (`jobId`, `jobId2`) and truck ids (`fromTeamId`, `toTeamId`).
 * `remaining` is the minutes still separating the player from the best plan if all the shown fixes were made
 * (exact when the fixes are on different trucks).
 */
export function coach(scenario, plan, best, opts = {}) {
  const ctx = compile(scenario)
  const player = evaluate(scenario, plan)
  const over = Math.round(player.cost - best.cost)
  const n = scenario.lesson?.n
  const out = { over, tip: n ? lessonTip(n) : null }
  if (over <= 0) {
    out.lines = [over < 0 ? 'You beat the best plan we found. Nothing to fix.' : 'You matched the best plan. Nothing to fix.']
    out.items = []; out.remaining = 0
    return out
  }
  const lab = jobLabels(scenario)
  const f = fixes(ctx, planToIdx(ctx, plan).routes)
  const lines = lessonLines(scenario, player, best, n, lab).slice(0, 2)
  const shown = []
  for (const it of f.items) {
    if (lines.length >= 3) break
    if (!lines.includes(it.text)) { lines.push(it.text); shown.push(it) }
  }
  if (!lines.length) {
    if (over < 3) lines.push('Within 3 min of the best plan.')
    else {
      const parts = partsText(player, best.result)
      lines.push(`Your day is ${over} min longer than the best plan${parts ? ` (${parts})` : ''}.`)
    }
  }
  if (n && lines.length < 3 && best.kind === 'optimal') {
    const t = bestRoutesText(scenario, best, lab)
    if (t) lines.push(t)
  }
  out.lines = lines.slice(0, 3)
  out.items = shown // exactly the fixes that have a line
  out.remaining = Math.max(0, Math.round(over - sum(shown.map(it => it.gain))))
  return out
}
