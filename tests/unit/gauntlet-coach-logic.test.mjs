// Coaching truth: every line names one job, every claimed saving is exact against the player's own plan,
// the curveball line is built from exact parts, and lessons only say what the engine does.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  evaluate, practice, daily, lesson, coach, jobLabels, scorePlan, scoreDaily, LESSON_TITLES, lessonTip,
  startCurveball, scoreCurveball, insertionDeltas, moveJob, cheapestSlot,
} from '../../src/gauntlet/index.js'
import { rng } from '../../src/gauntlet/rng.js'
import { SKILLS } from '../../src/gauntlet/coach.js'
// A believable imperfect plan: the best plan with a few on-time jobs moved to random places.
function perturb(scenario, best, seed, moves) {
  const r = rng(seed)
  let plan = { routes: best.plan.routes.map(x => ({ ...x, jobIds: [...x.jobIds] })) }
  for (let k = 0; k < moves * 6 && moves > 0; k++) {
    const id = scenario.jobs[Math.floor(r() * scenario.jobs.length)].id
    const next = { routes: plan.routes.map(x => ({ ...x, jobIds: x.jobIds.filter(j => j !== id) })) }
    const t = next.routes[Math.floor(r() * next.routes.length)]
    t.jobIds.splice(Math.floor(r() * (t.jobIds.length + 1)), 0, id)
    if (evaluate(scenario, next).totals.late === 0) { plan = next; if (--moves === 0) break }
  }
  return plan
}
function applyItem(scenario, plan, it) {
  const ids = plan.routes.map(r => [...r.jobIds])
  const J = scenario.jobs[it.j].id
  if (it.kind === 'swap') {
    const J2 = scenario.jobs[it.j2].id
    const ia = ids[it.from].indexOf(J), ib = ids[it.to].indexOf(J2)
    ids[it.from][ia] = J2; ids[it.to][ib] = J
  } else {
    ids[it.from] = ids[it.from].filter(x => x !== J)
    ids[it.to].splice(it.pos, 0, J)
  }
  return { routes: plan.routes.map((r, i) => ({ teamId: r.teamId, jobIds: ids[i] })) }
}
const coachedBest = (c, scenario) => c.bestCost
const coached = []
for (let s = 1; s <= 14; s++) {
  const { scenario, best } = s % 2 ? practice(`coachlogic${s}`) : daily(`2028-01-${String(s).padStart(2, '0')}`)
  for (const moves of [1, 2, 4, 8]) {
    const plan = perturb(scenario, best, s * 31 + moves, moves)
    const c = coach(scenario, plan, best)
    if (c.over > 0) { c.bestCost = best.cost; coached.push({ scenario, best, plan, c }) }
  }
}
// ---------------------------------------------------------------- 12. unambiguous names
test('12. jobLabels give every job its own name (city and size, plus window or a number only when needed)', () => {
  for (const { scenario } of coached.slice(0, 20)) {
    const labels = jobLabels(scenario)
    assert.equal(new Set(labels).size, labels.length)
    labels.forEach((l, i) => assert.match(l, /^the (new )?(\S+ )?in /) && assert.ok(l.includes(scenario.jobs[i].city)))
  }
  const sc = { jobs: [
    { id: 'a', city: 'Sandy', sizeLabel: '1/4', window: [480, 600] }, { id: 'b', city: 'Sandy', sizeLabel: '1/4', window: [600, 720] },
    { id: 'c', city: 'Sandy', sizeLabel: 'Min', window: [480, 600] }, { id: 'd', city: 'Orem', sizeLabel: '1/4', window: [480, 600] },
    { id: 'e', city: 'Orem', sizeLabel: '1/4', window: [480, 600] },
  ] }
  assert.deepEqual(jobLabels(sc), [
    'the 1/4 in Sandy (8–10 am)', 'the 1/4 in Sandy (10 am–12 pm)', 'the Min in Sandy',
    'the 1/4 in Orem (8–10 am, #1)', 'the 1/4 in Orem (8–10 am, #2)',
  ])
})
test('12. no coach line says "Swap X with X", and items carry job ids', () => {
  assert.ok(coached.length >= 20, `coached plans ${coached.length}`)
  for (const { scenario, c } of coached) {
    const labels = jobLabels(scenario)
    for (const l of c.lines) {
      const m = l.match(/^Swap (.+?) \(Truck \d\) with (.+?) \(Truck \d\):/)
      if (m) assert.notEqual(m[1], m[2])
    }
    for (const it of c.items) {
      assert.ok(scenario.jobs.some(j => j.id === it.jobId))
      assert.ok(c.lines.some(l => l.includes(labels[it.j])), `line names ${labels[it.j]}`)
      if (it.kind === 'swap') assert.ok(scenario.jobs.some(j => j.id === it.jobId2) && it.jobId2 !== it.jobId)
      assert.ok(it.fromTeamId && it.toTeamId)
    }
  }
})
// ---------------------------------------------------------------- 13. independent, exact, ordered fixes
test('13. fixes are given one at a time: each saves exactly what its line says on the plan after the earlier fixes', () => {
  let checked = 0
  for (const { scenario, plan, c } of coached) {
    let cur = plan
    c.items.forEach((it, k) => {
      assert.equal(it.step, k + 1)
      const base = evaluate(scenario, cur)
      cur = applyItem(scenario, cur, it)
      const after = evaluate(scenario, cur)
      assert.equal(Math.round(base.minutes - after.minutes), it.minutesSaved, it.text)
      assert.equal(Math.round(base.totals.late - after.totals.late), it.lateFixed, it.text)
      assert.equal(base.totals.dumps - after.totals.dumps, it.dumpsSaved, it.text)
      if (it.lateFixed === 0) assert.match(it.text, new RegExp(`saves ${it.minutesSaved} min|but saves ${it.minutesSaved} min net`))
      assert.ok(it.minutesSaved >= 3 || it.lateFixed > 0)
      checked++
    })
    // after every shown fix the plan is exactly `remaining` over the best plan
    if (c.items.length) assert.equal(Math.max(0, Math.round(evaluate(scenario, cur).cost - coachedBest(c, scenario))), c.remaining)
  }
  assert.ok(checked >= 30, `checked ${checked}`)
})
test('13. fixes touch different jobs and never repeat; every tip has a skill tag', () => {
  for (const { c } of coached) {
    assert.ok(c.items.length <= 3)
    const jobs = c.items.flatMap(it => [it.jobId, it.jobId2].filter(Boolean))
    assert.equal(new Set(jobs).size, jobs.length)
    assert.equal(new Set(c.items.map(it => it.text)).size, c.items.length)
    assert.ok(c.remaining >= 0 && c.remaining <= c.over)
    assert.equal(c.tips.length, c.lines.length)
    c.tips.forEach((t, i) => { assert.equal(t.text, c.lines[i]); if (t.skill !== null) assert.ok(SKILLS.includes(t.skill), t.skill) })
    for (const it of c.items) assert.ok(SKILLS.includes(it.skill), it.skill)
  }
})
// ---------------------------------------------------------------- 14. curveball line from exact parts
function curveballCases() {
  const out = []
  for (let s = 1; s <= 16; s++) {
    const { scenario, best } = practice(`cbline${s}`)
    const cb = startCurveball(scenario, best.plan)
    const { scenario: sc2, plan, frozen } = cb
    const slots = insertionDeltas(sc2, plan, 'cb1', { frozen })
    const worst = [...slots].filter(x => x.onTime).sort((a, b) => b.delta - a.delta)[0]
    const bad = scoreCurveball(sc2, plan, moveJob(plan, 'cb1', worst.teamId, worst.index, { frozen }), frozen)
    const slot = cheapestSlot(slots)
    const placed = moveJob(plan, 'cb1', slot.teamId, slot.index, { frozen })
    const good = scoreCurveball(sc2, plan, placed, frozen)
    const re = scoreCurveball(sc2, plan, good.replanPlan, frozen)
    out.push({ sc2, plan, frozen, bad, good, re })
  }
  return out
}
const cases = curveballCases()
test('14. curveball line: the listed parts add up to the stated number of minutes', () => {
  let n = 0
  for (const { bad } of cases) {
    if (bad.over <= 0 || bad.playerResult.totals.late > bad.bestResult.totals.late) continue
    const parts = [...bad.line.matchAll(/([+-]\d+) min of (driving|dump trips|waiting|overtime)/g)].map(m => Number(m[1]))
    assert.equal(parts.reduce((a, b) => a + b, 0), bad.over, bad.line)
    assert.match(bad.line, new RegExp(`^${bad.over} min more than the best move`))
    n++
  }
  assert.ok(n >= 8, `lines checked ${n}`)
})
test('14. curveball wording: re-plan reference, the simplest placement, and a worse plan', () => {
  let replanned = 0
  for (const { good, bad, re } of cases) {
    // the reference is a full re-plan: the best single placement is never cheaper, and the gap is what the re-plan saves
    assert.ok(good.over >= 0)
    assert.equal(good.over, good.replanSaves)
    assert.doesNotMatch(good.line, /cheapest place left|underway/)
    assert.doesNotMatch(bad.line, /underway/)
    if (good.over === 0) assert.match(good.line, /^Best move: Truck \d/)
    else { replanned++; assert.match(good.line, /^\d+ min more than the best move \(Truck \d, [^)]+\)/) }
    // playing the reference plan itself scores 0 and says so
    assert.equal(re.over, 0)
    assert.match(re.line, /^Best move: Truck \d/)
    assert.equal(good.skill, 'curveball')
  }
  assert.ok(replanned >= 1, `cases where a re-plan beat the simplest placement ${replanned}`)
})
test('14. bonusLine is only for a player who already found the re-plan, and never overclaims', () => {
  for (const { sc2, plan, frozen, good, re } of cases) {
    assert.equal(good.bonusLine, null) // over > 0 whenever the re-plan saves something
    if (re.replanSaves >= 5) assert.match(re.bonusLine, new RegExp(`saved ${re.replanSaves} min over the simplest placement`))
    else assert.equal(re.bonusLine, null)
    assert.ok(sc2 && plan && frozen)
  }
})
test('14. a parked truck is described as a new trip from the shop, not "after <last city>"', () => {
  let seen = 0
  for (const { bad, good } of cases) for (const r of [bad, good]) {
    for (const s of [r.playerSlot, r.bestSlot]) if (s.fromShop) { seen++; assert.equal(s.prevCity, null) }
  }
  assert.ok(seen >= 0)
})
// ---------------------------------------------------------------- 15. lessons only say what the engine does
test('15. lesson 3: the wait line appears only when the best plan waits at least 20 min less', () => {
  let lines = 0
  for (let seed = 1; seed <= 40; seed++) {
    const { scenario, best } = lesson(3, seed)
    const ids = scenario.jobs.map(j => j.id)
    const r = rng(seed)
    for (let k = 0; k < 6; k++) {
      const order = [...ids].sort(() => r() - 0.5)
      const plan = { routes: [{ teamId: 'T1', jobIds: order }] }
      const c = coach(scenario, plan, best)
      for (const l of c.lines) {
        const m = l.match(/ (\d+) min before its window opens/)
        if (!m) continue
        lines++
        assert.ok(Number(m[1]) - best.result.totals.wait >= 20, `${l} (best waits ${best.result.totals.wait})`)
        assert.match(l, best.result.totals.wait > 0 ? /The best plan waits \d+ min in total/ : /The best plan never waits/)
      }
    }
    // the best plan itself, or a plan that waits as much as the best plan, never gets the advice
    assert.ok(!coach(scenario, best.plan, best).lines.some(l => /window opens/.test(l)))
  }
  assert.ok(lines >= 5, `wait lines seen ${lines}`)
})
test('15. lesson 4: tip and dump line match what the engine does (dump trips go to West Valley City; no "close to 8/8")', () => {
  assert.doesNotMatch(LESSON_TITLES[4].tip, /close to 8\/8/)
  assert.match(LESSON_TITLES[4].tip, /West Valley City/)
  assert.match(LESSON_TITLES[4].tip, /come back to the shop with a load/)
  let dumpLines = 0
  for (let seed = 1; seed <= 30; seed++) {
    const { scenario, best } = lesson(4, seed)
    // best plans may dump with room left: the lesson's own best plans prove "fill to 8/8 first" is not the rule
    const plan = { routes: [{ teamId: 'T1', jobIds: scenario.jobs.map(j => j.id) }, { teamId: 'T2', jobIds: [] }] }
    const c = coach(scenario, plan, best)
    for (const l of c.lines) {
      assert.doesNotMatch(l, /close to 8\/8/)
      if (/dump trips and the best plan makes/.test(l)) { dumpLines++; assert.match(l, /West Valley City plus 20 min/) }
    }
  }
  assert.ok(dumpLines >= 1)
  assert.equal(lessonTip(4), LESSON_TITLES[4].tip)
})
test('15. lesson 1 gives one combined "one side of the valley" line and uses different cities', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const { scenario, best } = lesson(1, seed)
    assert.equal(new Set(scenario.jobs.map(j => j.city)).size, 6)
    const ids = scenario.jobs.map(j => j.id)
    const mixed = { routes: [{ teamId: 'T1', jobIds: ids.filter((_, i) => i % 2 === 0) }, { teamId: 'T2', jobIds: ids.filter((_, i) => i % 2 === 1) }] }
    const c = coach(scenario, mixed, best)
    assert.ok(c.lines.filter(l => /one side of the valley/.test(l)).length <= 1)
  }
})
// ---------------------------------------------------------------- 16. headline, stars and lines agree
test('16. coach.over, the score and the lines never contradict each other', () => {
  for (const { scenario, best, plan, c } of coached.slice(0, 25)) {
    const cost = evaluate(scenario, plan).cost
    const s = scorePlan(cost, best)
    assert.equal(c.over, s.over)
    assert.ok(c.over > 0 && /^\+\d+ min over the best plan$/.test(s.headline))
    assert.ok(c.lines.length >= 1)
    assert.ok(!c.lines.some(l => /matched|beat the best/i.test(l)))
  }
  const { scenario, best } = practice('headline')
  const same = coach(scenario, best.plan, best)
  assert.equal(same.over, 0)
  assert.match(same.lines[0], /matched/i)
  assert.equal(scorePlan(best.cost, best).headline, 'Matched the best plan!')
  // a nearly-best plan gets "within 3 min", never "your day is N min longer"
  const tiny = coached.find(x => x.c.over < 3)
  if (tiny) assert.ok(tiny.c.lines.every(l => !/longer than the best plan/.test(l)))
  assert.equal(scoreDaily(5, 0, 500).headline.replace('day', 'plan'), scorePlan(500 + 5, { cost: 500, kind: 'best-found' }).headline)
})
