// Coaching: up to 3 plain-language lines comparing the player's plan with the best plan.
// Diffing against the solver's plan is noise on a full day, so the lines come from the biggest single changes
// the player could have made (steepest descent: apply the best improving move, repeat).
import { compile, evalRoute, planToIdx, evaluate } from './engine.js'
import { driveMinutes, NORTH_CITIES, SOUTH_CITIES } from './data.js'
import { LESSON_TITLES } from './generate.js'

const sum = a => a.reduce((x, y) => x + y, 0)

/** One-sentence intro tip for a lesson (1-4), or null. */
export function lessonTip(n) {
  return LESSON_TITLES[n]?.tip ?? null
}

function fixes(ctx, start, maxSteps = 12) {
  let routes = start.map(r => [...r])
  const ev = (seq, detail = false) => evalRoute(ctx, seq, null, detail)
  let costs = routes.map(r => ev(r))
  const items = []
  const name = t => ctx.sc.teams[t].name, city = j => ctx.sc.jobs[j].city
  for (let step = 0; step < maxSteps; step++) {
    let best = null
    const consider = (a, na, b, nb, desc) => {
      const gain = costs[a] + (b === a ? 0 : costs[b]) - ev(na) - (b === a ? 0 : ev(nb))
      if (gain > 0.5 && (!best || gain > best.gain)) best = { gain, a, na, b, nb, desc }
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
    if (!best) break
    const { a, na, b, nb, desc } = best
    const before = [ev(routes[a], true), a === b ? null : ev(routes[b], true)].filter(Boolean)
    const after = [ev(na, true), a === b ? null : ev(nb, true)].filter(Boolean)
    const delta = k => sum(before.map(x => x[k])) - sum(after.map(x => x[k]))
    const eff = { minutesSaved: Math.round(delta('minutes')), lateFixed: Math.round(delta('late')), dumpsSaved: delta('dumps') }
    const near = desc.kind === 'move'
      ? nearest(ctx, nb, desc.j)
      : null
    const receiver = near && near.dt === 0 ? ` (${name(b)} already works in ${city(desc.j)})`
      : near && near.dt <= 25 ? ` (${name(b)} already stops in ${city(near.x)}, ${near.dt} min away)` : ''
    const gain = eff.lateFixed > 0 ? `fixes ${eff.lateFixed} min of lateness`
      : `saves ${eff.minutesSaved} min${eff.dumpsSaved > 0 ? ' and a dump trip' : ''}`
    let text
    if (desc.kind === 'move') text = `Move ${city(desc.j)} from ${name(a)} to ${name(b)}${receiver}: ${gain}.`
    else if (desc.kind === 'swap') text = `Swap ${city(desc.j)} (${name(a)}) with ${city(desc.j2)} (${name(b)}): ${gain}.`
    else text = `On ${name(a)}, do ${city(desc.j)} ${desc.after === null ? 'first' : 'after ' + city(desc.after)}: ${gain}.`
    items.push({ ...desc, ...eff, text })
    routes[a] = na; routes[b] = nb
    costs[a] = ev(na); costs[b] = ev(nb)
  }
  return { items, remaining: sum(costs), routes }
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

function lessonLines(scenario, player, best, n) {
  const lines = []
  const cityOf = id => scenario.jobs.find(j => j.id === id).city
  if (n === 1) {
    for (const t of player.teams) {
      const north = t.jobIds.map(cityOf).filter(c => NORTH_CITIES.includes(c))
      const south = t.jobIds.map(cityOf).filter(c => SOUTH_CITIES.includes(c))
      if (north.length && south.length) lines.push(`${t.name} drives to ${north[0]} in the north and ${south[0]} in the south. Give each truck one side of the valley.`)
    }
  }
  if (n === 3) {
    for (const t of player.teams) {
      const w = t.stops.find(s => s.kind === 'job' && s.wait >= 20)
      if (w) lines.push(`${t.name} waits ${w.wait} min at ${w.city} for its window to open. Do a job that is already open first.`)
    }
  }
  if (n === 4 || n === undefined) {
    if (player.totals.dumps > best.result.totals.dumps) {
      lines.push(`You made ${player.totals.dumps} dump trips and the best plan makes ${best.result.totals.dumps}. Each dump costs the drive plus 20 min, so fill a truck close to 8/8 before it dumps.`)
    }
  }
  for (const t of player.teams) for (const s of t.stops) {
    if (s.kind === 'job' && s.late > 0) lines.push(`${t.name} reaches ${s.city} ${s.late} min after its window closes.`)
  }
  return lines
}

/**
 * Coaching for a locked-in plan.
 * best = { plan, result, cost, kind } from generate()/solveScenario(). Returns
 * { lines: [up to 3 strings], items: [structured fixes], over, remaining, tip }.
 * `remaining` is the minutes still separating the player's plan from the best plan after those fixes.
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
  const f = fixes(ctx, planToIdx(ctx, plan).routes)
  const lines = lessonLines(scenario, player, best, n).slice(0, 2)
  // Skip tiny fixes (under 3 min) and repeats, so every line is worth acting on.
  for (const it of f.items) {
    if (lines.length >= 3) break
    const saved = it.minutesSaved ?? it.driveSaved ?? 3
    if (saved < 3 && !(it.lateFixed > 0)) continue
    if (!lines.includes(it.text)) lines.push(it.text)
  }
  if (!lines.length) {
    lines.push(`Your day is ${over} min longer than the best plan: ${player.totals.drive} min of driving against ${best.result.totals.drive}.`)
  }
  out.lines = lines.slice(0, 3)
  out.items = f.items.slice(0, 3)
  out.remaining = Math.max(0, Math.round(f.remaining - best.cost))
  return out
}
