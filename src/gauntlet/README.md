# Gauntlet engine

Pure logic for The Gauntlet (no React, no network, no dependencies). Import from `./index.js`. Full guide with JSON examples: [API.md](./API.md); the summary below is the same API.

Times are minutes since midnight, sizes are eighths of a truck, costs are whole minutes. Every truck starts at 8:00 am and ends at the shop in Salt Lake City (it may come back loaded; End of Day handles that), dumping only when a load won't fit, at the one dump (West Valley City, drive times estimated). Plans and scenarios are plain JSON and are never mutated.

```js
import { daily, practice, lesson, evaluate, insertionDeltas, moveJob, unassign, issues, canLockIn,
  scorePlan, coach, startCurveball, scoreCurveball, scoreDaily, mountainDate } from './index.js'

const { scenario, best } = daily(mountainDate())  // also practice(seed), lesson(1..8, seed)
// best = { plan, result, cost, kind: 'optimal' | 'best-found' }  (about 200 ms for a Daily; run it after first paint)

let plan = { routes: [{ teamId: 'T1', jobIds: [] }, { teamId: 'T2', jobIds: [] }] }  // dumps are added by the engine
const slots = insertionDeltas(scenario, plan, 'j3')   // [{ teamId, index, delta, onTime, ... }] for "+ Place here (+7 min)"
plan = moveJob(plan, 'j3', 'T1', 0)                    // place or move; unassign(plan, 'j3') sends it back
const r = evaluate(scenario, plan)                     // { cost, minutes, totals, teams: [{ stops: [...] }], issues, canLockIn }
canLockIn(scenario, plan)                              // false while a job is unassigned or a truck arrives late
issues(scenario, plan)                                 // [{ type, blocking, text: 'Truck 3 is 25 min late to Draper: fix it first.' }]

scorePlan(r.cost, best)   // { over: 30, stars: 2, headline: '+30 min over the best plan', referenceLabel: 'Best plan we found', ... }
coach(scenario, plan, best) // { lines: [<= 3 plain sentences], tip, over, remaining }

const cb = startCurveball(scenario, plan)  // freezes what was driven by cb.at; use cb.scenario and { frozen: cb.frozen } from here
scoreCurveball(cb.scenario, cb.plan, finalPlan, cb.frozen) // { over, line, bonusLine, ... } vs the best placement of the new job
scoreDaily(planOver, curveOver, best.cost)                  // { totalOver, curveOver (never negative), stars, headline }
```

Files: `data.js` (drive times incl. the estimated West Valley City row, coordinates, sizes, dump site), `engine.js` (compile, route timeline with automatic dumps, `evaluate`), `plan.js` (editing helpers, `insertionDeltas`), `solve.js` (exact for 8 jobs or fewer, seeded heuristic for days), `generate.js` (`daily`, `practice`, `lesson`), `curveball.js`, `coach.js`, `score.js` (stars, headlines, weekly leaderboard maths), `format.js`, `rng.js`.

Rules: a plan can be locked in only when every job has a truck and nobody arrives after a window closes. Reference labels: "Best plan" when exact, "Best plan we found" when the heuristic found it; a player who beats a found plan gets a negative `over` and "Beat our best plan by N min!".

Assumptions to confirm with the owner: shop in Salt Lake City, one dump in West Valley City (estimated drive times), service time 15 min + 8 per eighth (+10 commercial), 20 min per dump, every truck dumps on the way home, TP = 9.5/8 with a mid-job dump trip, window mix, waiting counts as minutes, placeholder city mix.
