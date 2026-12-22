// Coaching: up to 3 plain-language lines comparing the player's plan with the best plan.
// Diffing against the solver's plan is noise on a full day, so the lines come from the biggest single changes
// the player could have made to their own plan (each measured on its own, on different jobs).
import { compile, evalRoute, planToIdx, evaluate, legMinutes, CONFIG } from './engine.js'
import { NORTH_CITIES, SOUTH_CITIES, CANYON_CITIES, SHOP_CITY, FAR_MINUTES } from './data.js'
export { FAR_MINUTES }
import { LESSON_TITLES } from './generate.js'
import { windowLabel } from './format.js'

const sum = a => a.reduce((x, y) => x + y, 0)

/** One-sentence intro tip for a lesson (1-8), or null. */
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
/** Skill tags every coach tip carries. */
export const SKILLS = ['cluster', 'order', 'window', 'dump-timing', 'truck-load', 'overtime', 'far-city', 'curveball']
/**
 * Up to `max` changes to the player's plan, given one at a time: the first is the biggest single change to the plan as
 * it is, the second is the biggest change to the plan AFTER the first was made, and so on. Each saves exactly what its text
 * says at its own step (`step` is 1, 2, 3), so the savings add up and `remaining` is exact. Each touches different jobs from
 * the others and saves at least 3 min (or fixes lateness).
 */
function fixes(ctx, start, max = 3) {
  const routes = start.map(r => [...r])
  const ev = (seq, detail = false) => evalRoute(ctx, seq, null, detail)
  const lab = jobLabels(ctx.sc)
  const name = t => ctx.sc.teams[t].name, city = j => ctx.sc.jobs[j].city
  const chosen = [], usedJobs = new Set()
  const KIND = { move: 0, swap: 1, reorder: 2 }
  for (let step = 1; step <= max; step++) {
    const costs = routes.map(r => ev(r))
    const cands = []
    const consider = (a, na, b, nb, desc) => {
      const gain = costs[a] + (b === a ? 0 : costs[b]) - ev(na) - (b === a ? 0 : ev(nb))
      if (gain > 0.5) cands.push({ gain, a, na, b, nb, desc })
    }
    for (let a = 0; a < routes.length; a++) for (let i = 0; i < routes[a].length; i++) {
      const j = routes[a][i], ra = routes[a].slice(0, i).concat(routes[a].slice(i + 1))
      if (usedJobs.has(j)) continue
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
        if (usedJobs.has(routes[b][k])) continue
        const na = routes[a].slice(), nb = routes[b].slice()
        na[i] = routes[b][k]; nb[k] = j
        consider(a, na, b, nb, { kind: 'swap', j, j2: routes[b][k], from: a, to: b })
      }
    }
    cands.sort((x, y) => y.gain - x.gain || KIND[x.desc.kind] - KIND[y.desc.kind] || x.desc.j - y.desc.j || (x.desc.j2 ?? -1) - (y.desc.j2 ?? -1) || x.desc.pos - y.desc.pos)
    const effectOf = c => {
      const before = [ev(routes[c.a], true), c.a === c.b ? null : ev(routes[c.b], true)].filter(Boolean)
      const after = [ev(c.na, true), c.a === c.b ? null : ev(c.nb, true)].filter(Boolean)
      const delta = k => sum(before.map(x => x[k])) - sum(after.map(x => x[k]))
      return {
        minutesSaved: Math.round(delta('minutes')), lateFixed: Math.round(delta('late')), dumpsSaved: delta('dumps'),
        driveSaved: Math.round(delta('drive')), dumpMinSaved: Math.round(delta('dumpMin')), waitSaved: Math.round(delta('wait')),
        overtimeSaved: Math.round(delta('overtime')),
      }
    }
    let pick = null, eff = null
    for (const c of cands) {
      const e = effectOf(c)
      if (e.minutesSaved >= 3 || e.lateFixed > 0) { pick = c; eff = e; break }
    }
    if (!pick) break
    const { desc, a, b } = pick
    const near = desc.kind === 'move' ? nearest(ctx, pick.nb, desc.j) : null
    const receiver = near && near.dt === 0 ? ` (${name(b)} already works in ${city(near.x)})`
      : near && near.dt <= 25 ? ` (${name(b)} already stops in ${city(near.x)}, ${near.dt} min away)` : ''
    const gain = gainText(eff)
    let text
    if (desc.kind === 'move') text = `Move ${lab[desc.j]} from ${name(a)} to ${name(b)}${receiver}: ${gain}.`
    else if (desc.kind === 'swap') text = `Swap ${lab[desc.j]} (${name(a)}) with ${lab[desc.j2]} (${name(b)}): ${gain}.`
    else text = `On ${name(a)}, do ${lab[desc.j]} ${desc.after === null ? 'first' : 'after ' + lab[desc.after]}: ${gain}.`
    const job = ctx.sc.jobs[desc.j]
    const farJob = legMinutes(ctx.sc, SHOP_CITY, job.city) >= FAR_MINUTES
    chosen.push({
      ...desc, ...eff, step, text, jobId: ctx.jobIds[desc.j], jobId2: desc.j2 === undefined ? undefined : ctx.jobIds[desc.j2],
      fromTeamId: ctx.teamIds[a], toTeamId: ctx.teamIds[b], gain: pick.gain,
      skill: skillOf(eff, desc, job, farJob),
    })
    for (const x of [desc.j, desc.j2]) if (x !== undefined) usedJobs.add(x)
    routes[a] = pick.na; routes[b] = pick.nb
  }
  return { items: chosen }
}
/** The skill a fix teaches: whichever measured part saved the most (all parts come from the engine's own numbers). */
function skillOf(eff, desc, job, farJob) {
  if (eff.lateFixed > 0 || eff.waitSaved >= Math.max(eff.driveSaved, eff.dumpMinSaved, 2 * eff.overtimeSaved)) return 'window'
  const parts = [['drive', eff.driveSaved], ['dump', eff.dumpMinSaved], ['overtime', 2 * eff.overtimeSaved]]
  parts.sort((x, y) => y[1] - x[1])
  const top = parts[0][0]
  if (top === 'dump') return job.size > CONFIG.CAP ? 'truck-load' : 'dump-timing'
  if (top === 'overtime') return 'overtime'
  if (farJob && desc.kind !== 'reorder') return 'far-city'
  return desc.kind === 'reorder' ? 'order' : 'cluster'
}
function nearest(ctx, seq, j) {
  let best = null
  for (const x of seq) {
    if (x === j) continue
    const dt = legMinutes(ctx.sc, ctx.sc.jobs[x].city, ctx.sc.jobs[j].city)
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
const T = (text, skill) => ({ text, skill })
/** Lesson and plan-level lines. Each states only something that can be read off the player's plan or the engine's numbers. */
function planLines(scenario, player, best, n, lab) {
  const lines = []
  const idx = id => scenario.jobs.findIndex(j => j.id === id)
  const job = id => scenario.jobs[idx(id)]
  const cityOf = id => job(id).city
  const bestTeams = best.result?.teams || []
  if (n === 1) {
    const mixed = []
    for (const t of player.teams) {
      const north = t.jobIds.map(cityOf).filter(c => NORTH_CITIES.includes(c))
      const south = t.jobIds.map(cityOf).filter(c => SOUTH_CITIES.includes(c))
      if (north.length && south.length) mixed.push(`${t.name} mixes ${north.join(', ')} (north) with ${south.join(', ')} (south).`)
    }
    if (mixed.length) lines.push(T(`${mixed.join(' ')} Give each truck one side of the valley.`, 'cluster'))
  }
  if (n === 3) {
    // only advise when the best plan really waits less than this plan does at that stop
    const bestWait = best.result?.totals?.wait ?? 0
    for (const t of player.teams) {
      const w = t.stops.find(s => s.kind === 'job' && s.wait >= 20 && s.wait - bestWait >= 20)
      if (w) lines.push(T(`${t.name} arrives at ${lab[idx(w.jobId)]} ${w.wait} min before its window opens and waits. ${bestWait > 0 ? `The best plan waits ${bestWait} min in total` : 'The best plan never waits'}: do a job that is already open first.`, 'window'))
    }
  }
  if (n === 4 || n === 6 || n === undefined) {
    if (player.totals.dumps > best.result.totals.dumps) {
      lines.push(T(`You made ${player.totals.dumps} dump trips and the best plan makes ${best.result.totals.dumps}. Each dump costs the drive to West Valley City plus 20 min, so group jobs so trucks dump as seldom as possible.`, n === 6 ? 'truck-load' : 'dump-timing'))
    }
  }
  if (n === 5) {
    const far = scenario.jobs.filter(j => legMinutes(scenario, SHOP_CITY, j.city) >= FAR_MINUTES).map(j => j.id)
    const trucksWith = (teams, ids) => teams.filter(t => t.jobIds.some(id => ids.includes(id))).length
    const pt = trucksWith(player.teams, far), bt = trucksWith(bestTeams, far)
    if (far.length >= 2 && pt > bt) {
      lines.push(T(`The far jobs (${far.map(id => lab[idx(id)].replace(/^the /, '')).join(' and ')}) are on ${pt} different trucks. The best plan puts them on ${bt === 1 ? 'one truck' : bt + ' trucks'}.`, 'far-city'))
    }
  }
  if (player.totals.dumps > best.result.totals.dumps) {
    for (const t of player.teams) {
      const k = t.stops.findIndex((st, i) => st.kind === 'dump' && !st.midJob && !st.final && t.stops[i + 1]?.kind === 'job' && job(t.stops[i + 1].jobId).size > CONFIG.CAP)
      if (k >= 0) {
        lines.push(T(`${t.name} makes a dump trip just before ${lab[idx(t.stops[k + 1].jobId)]}, a load bigger than one truck that needs an empty truck. Your plan makes ${player.totals.dumps} dump trips and the best plan makes ${best.result.totals.dumps}.`, 'truck-load'))
        break
      }
    }
  }
  if (n === 8 || scenario.condition) {
    const can = scenario.condition?.cities || CANYON_CITIES
    const trucksIn = teams => teams.filter(t => t.jobIds.some(id => can.includes(cityOf(id)))).length
    const pt = trucksIn(player.teams), bt = trucksIn(bestTeams)
    if (pt > bt) {
      const pct = scenario.condition ? Math.round((scenario.condition.mult - 1) * 100) : 0
      lines.push(T(`${pt} of your trucks go to ${can.join(' or ')} and the best plan sends ${bt}.${pct ? ` Every drive to or from those cities takes ${pct}% longer today.` : ''}`, 'far-city'))
    }
  }
  for (const t of player.teams) for (const s of t.stops) {
    if (s.kind === 'job' && s.late > 0) lines.push(T(`${t.name} reaches ${lab[idx(s.jobId)]} ${s.late} min after its window closes.`, 'window'))
  }
  if (player.totals.overtime > (best.result?.totals?.overtime ?? 0)) {
    const t = [...player.teams].sort((x, y) => y.overtime - x.overtime)[0]
    if (t.overtime > 0) lines.push(T(`${t.name} finishes ${t.overtime} min after 6:00 pm and overtime counts double. The best plan has ${best.result?.totals?.overtime ?? 0} min of overtime in total.`, 'overtime'))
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
 * { lines: [up to 3 strings], tips: [{ text, skill }], items: [structured fixes], over, remaining, remainingLine, tip }.
 * `tips[i]` goes with `lines[i]` and carries a skill tag (see SKILLS: 'cluster', 'order', 'window', 'dump-timing', 'truck-load',
 * 'overtime', 'far-city'). Fix lines are given one at a time: each `items[k]` (step k+1) is measured on the plan after the earlier
 * fixes were made, so the savings add up. Items carry job ids (`jobId`, `jobId2`), truck ids, `skill` and the parts that were saved.
 * `remaining` is the minutes still separating the player from the best plan once every shown fix is made, so it is exact when the
 * shown lines are all fixes (a lesson line or a lateness line is a different view of the same minutes and is not subtracted).
 */
export function coach(scenario, plan, best, opts = {}) {
  const ctx = compile(scenario)
  const player = evaluate(scenario, plan)
  const over = Math.round(player.cost - best.cost)
  const n = scenario.lesson?.n
  const out = { over, tip: n ? lessonTip(n) : null }
  if (over <= 0) {
    out.lines = [over < 0 ? 'You beat the best plan we found. Nothing to fix.' : 'You matched the best plan. Nothing to fix.']
    out.tips = [{ text: out.lines[0], skill: null }]
    out.items = []; out.remaining = 0; out.remainingLine = null
    return out
  }
  const lab = jobLabels(scenario)
  const f = fixes(ctx, planToIdx(ctx, plan).routes)
  const tips = planLines(scenario, player, best, n, lab).slice(0, 2)
  const shown = []
  for (const it of f.items) {
    if (tips.length >= 3) break
    if (!tips.some(t => t.text === it.text)) { tips.push(T(it.text, it.skill)); shown.push(it) }
  }
  if (!tips.length) {
    if (over < 3) tips.push(T('Within 3 min of the best plan.', 'cluster'))
    else {
      const parts = partsText(player, best.result)
      tips.push(T(`Your day is ${over} min longer than the best plan${parts ? ` (${parts})` : ''}.`, 'cluster'))
    }
  }
  if (n && tips.length < 3 && best.kind === 'optimal') {
    const t = bestRoutesText(scenario, best, lab)
    if (t) tips.push(T(t, null))
  }
  out.tips = tips.slice(0, 3)
  out.lines = out.tips.map(t => t.text)
  out.items = shown // exactly the fixes that have a line
  out.remaining = Math.max(0, Math.round(over - sum(shown.map(it => it.minutesSaved + 30 * it.lateFixed))))
  out.remainingLine = shown.length ? (out.remaining > 0 ? `After ${shown.length === 1 ? 'that change' : 'these changes'} you would still be ${out.remaining} min over the best plan.` : 'Those changes would match the best plan.') : null
  return out
}
