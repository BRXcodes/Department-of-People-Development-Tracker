# Gauntlet engine API (for the UI builders)

Code: `src/gauntlet/` in team-manager. Import everything from `../gauntlet/index.js` (relative `.js` imports, no React, no network, no new dependencies). Everything is plain JSON in, plain JSON out. Never mutate a scenario or plan; every helper returns a new object. Times are minutes since midnight (`480` = 8:00 am), sizes are eighths of a truck, costs are whole minutes.

## Concepts

- **Single home base**: every truck starts at 8:00 am and ends at the shop in Salt Lake City. Trucks are `T1`..`Tn`, named "Truck 1".. (identical to each other).
- **Plan** (what the UI edits): `{ routes: [{ teamId: 'T1', jobIds: ['j3','j7'] }, ...] }`. Order in `jobIds` is the stop order. Dumps are never in the plan; the engine adds them.
- **Cost** = drive minutes + dump minutes (20 each) + WAIT minutes (paid idle time before a window opens) + 2 x overtime minutes (after 6:00 pm) + 30 x late minutes. Show `minutes` (= cost without the late penalty, wait included) in the sticky bar; a plan with late arrivals cannot be locked in anyway.
- **Late** = arriving after the window closes. Arriving early waits (`wait`, counted in minutes). **Dumps**: there is ONE dump location, `Dump (West Valley City)` (`DUMP_SITES`, `DUMP_CITY`); West Valley City is not a customer city, and its drive times are ESTIMATES (`DUMP_ESTIMATED`; show "estimated" until the owner GPS-checks them). Dumps are chosen automatically and time-aware (the cheapest set that never overfills a truck and never makes a window slip). Every truck with a load dumps on the way home (last stop `final: true`). A TP job (9.5/8, bigger than a truck) is worked in two parts: fill the truck, a round trip to the dump (a dump stop with `midJob: true`, right after the job stop, `driveMin` = round trip), then finish with the rest on board (`load` after the job = 1.5).
- **over** = player cost minus best-plan cost, in minutes. Lower is better; negative means the player beat a `'best-found'` reference (never hidden).
- `scenario` objects are cached by identity (`WeakMap`). Keep the same object in React state; do not spread-copy it per render.

## Make a scenario

```js
import { daily, practice, lesson, mountainDate } from '../gauntlet/index.js'
const { scenario, best } = daily(mountainDate())   // 'YYYY-MM-DD' in Mountain time, same day for everyone
const p = practice('k3x9')                         // any string/number, put it in the share link
const l = lesson(2, 1)                             // lessons 1-4; seed picks the instance (use a fixed seed or Date.now())
```

Each returns `{ scenario, best: { plan, result, cost, kind } }`. `best.kind` is `'optimal'` (lessons, exact) or `'best-found'` (days). Keep `best` out of the UI until the player locks in.

Timing (node 24 on the dev Mac; a phone is about 3-4x slower): `daily()` p50 about 160 ms (p95 about 350, retries of rejected days), `practice()` p50 about 35 ms, lessons under 15 ms. The Daily is deterministic across JS engines (no comparator uses the RNG); `SCENARIO_VERSION` is 3. Call `daily()` from a `setTimeout`/after first paint behind a "Building today's day..." state, then cache the `{scenario, best}` in memory.

Scenario (abridged, lesson 4):

```json
{
  "v": 3, "kind": "lesson", "seed": "lesson4-1", "franchise": "slc", "title": "Lesson 4: Truck space",
  "shop": { "city": "Salt Lake City" }, "startMin": 480, "shiftEnd": 1080, "cap": 8,
  "teams": [{ "id": "T1", "name": "Truck 1" }, { "id": "T2", "name": "Truck 2" }],
  "jobs": [
    { "id": "j1", "city": "Orem", "size": 2, "sizeLabel": "1/4", "price": 378, "type": "residential", "svc": 31, "window": [480, 840] },
    { "id": "j2", "city": "Murray", "size": 1, "sizeLabel": "1/8", "price": 258, "type": "residential", "svc": 23, "window": [480, 840] }
  ],
  "dumpSites": [
    { "id": "dump", "name": "Dump (West Valley City)", "city": "West Valley City", "estimated": true }
  ],
  "lesson": { "n": 4, "title": "Truck space", "tip": "A truck holds 8/8. ..." }
}
```

- `kind`: `'daily' | 'practice' | 'lesson'`. Lessons carry `lesson: { n, title, tip }`. Days (daily, practice) carry `curveball: { at, job }` (job id `cb1`, not in `jobs`).
- Job: `size` in eighths (`sizeLabel` for display, `price` may be `null` for "<Min"), `type`, `svc` service minutes, `window: [open, close]` or absent for "anytime". Day windows are 2 hours: 8-10, 10-12, 12-2, 2-4, drawn from a booking mix (`DAY_WINDOW_MIX`, 8-10 most common) independent of any plan; days with no on-time plan, or a best plan with an idle truck or more than 9 jobs on a truck, are regenerated. Lesson windows: lesson 1 `[480,660]` (due by 11 am), lesson 3 morning `[480,720]` / afternoon `[720,960]`, lesson 4 `[480,840]`. `windowLabel(win)` gives "8–10 am". `timeLabel(min)` gives "9:30 am".
- Real-sized days: Daily = 5 trucks, 20-24 jobs (decision: about 22 jobs keeps a phone session at 3-5 minutes while keeping real teams of 4-5 stops); Practice = 4 trucks, 14-18 jobs. Real size mix, 14% commercial.
- Drawing the map: `CITY_COORDS[city] = [lat, lng]` (includes West Valley City), `SHOP_CITY`, `DUMP_SITES` (each with `city`), `DRIVE_TIMES`/`driveMinutes(a, b)`. `CITIES` is the 23 customer cities; `driveMinutes` also accepts 'West Valley City'. `jobWindowLabel(job)` is the label for a job's window (the curveball job reads "by 5 pm").

## Evaluate a plan

```js
const r = evaluate(scenario, plan)               // opts: { frozen } (curveball stage)
```

```json
{
  "cost": 419, "minutes": 419,
  "totals": { "drive": 399, "dumpMin": 20, "dumps": 1, "late": 0, "wait": 0, "overtime": 0, "minutes": 419, "cost": 419 },
  "teams": [{
    "teamId": "T1", "name": "Truck 1", "jobIds": ["j4","j3","j6"], "jobCount": 3,
    "cost": 163, "minutes": 163, "drive": 163, "dumpMin": 0, "dumps": 0, "late": 0, "wait": 0, "overtime": 0,
    "finish": 752, "returnDrive": 40,
    "stops": [
      { "kind": "job", "jobId": "j4", "city": "Pleasant Grove", "driveMin": 44, "arrive": 524, "wait": 0, "late": 0, "start": 524, "depart": 547, "load": 1 },
      { "kind": "dump", "siteId": "dump", "name": "Dump (West Valley City)", "city": "West Valley City", "driveMin": 43, "arrive": 640, "depart": 660, "load": 8, "final": false }
    ]
  }],
  "unassigned": [],
  "issues": [],
  "canLockIn": true
}
```

- `stops` is the timeline in order, with dumps already inserted. `load` is the truck load in eighths after that job (`6` means "6/8"; for a dump it is the load just before dumping). `arrive` is when the truck reaches the place, `start` is when work starts (after any `wait`), `late` is minutes past the window close.
- `teams[i].finish` is when the truck is back at the shop. Dump stops also carry `final` (a dump after the last job, only when cheaper) or `midJob` + `jobId` (TP). `totals.wait` and `teams[i].wait` are minutes of waiting and are part of `minutes`.
- Unused trucks cost 0 and have `stops: []`.

## Live feedback while editing

```js
import { insertionDeltas, cheapestSlot, moveJob, unassign, nudgeJob, issues, canLockIn, findJob, unassignedJobs } from '../gauntlet/index.js'

const slots = insertionDeltas(scenario, plan, jobId)       // for "+ Place here (+7 min)" labels
```

```json
[{ "teamId": "T1", "index": 0, "delta": 60, "driveDelta": 40, "dumpsDelta": 1, "late": 0, "lateAdded": 0, "onTime": true }]
```

- One entry per (truck, position). The job is first taken off the plan if it is on it, and `index` counts stops on that truck without it. Pass the same `teamId, index` to `moveJob`. Label with `delta` (minutes added, can be negative: "-4 min"); if `!onTime` show "late" (or `+${late} min late`) instead. `dumpsDelta > 0` can show "+ dump".
- `cheapestSlot(slots)` is the best slot (by minutes plus late penalty), useful for a hint button.
- `moveJob(plan, jobId, teamId, index)` returns the new plan (index is clamped; unknown truck returns `null`). Moving a placed job and placing a tray job are the same call. `unassign(plan, jobId)` sends it back to the tray. `nudgeJob(plan, jobId, -1|1)` moves one place earlier/later (null at the ends). `findJob(plan, jobId)` gives `{ teamId, index }` or `null`. `unassignedJobs(scenario, plan)` is the tray.
- `issues(scenario, plan)` and `canLockIn(scenario, plan)`:

```json
[
  { "type": "unassigned", "blocking": true, "jobId": "j1", "text": "The 1/4 job in Orem still needs a truck." },
  { "type": "late", "blocking": true, "teamId": "T3", "jobId": "j9", "minutes": 25, "text": "Truck 3 is 25 min late to Draper: fix it first." },
  { "type": "overtime", "blocking": false, "teamId": "T2", "minutes": 12, "text": "Truck 2 finishes 12 min after 6:00 pm (overtime counts double)." }
]
```

  `canLockIn` is true when no issue has `blocking: true` (all jobs assigned, nobody late). Show the first blocking `text` next to the disabled Lock in button. Overtime is a warning only. (`evaluate().issues` and `.canLockIn` give the same thing without a second pass.)

## Lock in and score the planning round

```js
import { scorePlan, coach } from '../gauntlet/index.js'
const s = scorePlan(evaluate(scenario, plan).cost, best)
```

```json
{ "over": 30, "stars": 2, "referenceLabel": "Best plan we found", "headline": "+30 min over the best plan", "efficiency": 94, "matched": false, "beat": false }
```

- Headline: `+N min over the best plan`, `Matched the best plan!`, or (best-found only, player cheaper) `Beat our best plan by N min!`. Stars: 3 within 3%, 2 within 10%, 1 within 25% of the best cost. `referenceLabel` is "Best plan" for exact references and "Best plan we found" otherwise. `efficiency` is secondary and capped at 100.
- `coach(scenario, plan, best)` -> `{ lines: [up to 3 sentences], items, over, remaining, tip }`. `lines` are what to show. `tip` is the lesson intro tip (also `lessonTip(n)`). `remaining` is the minutes still separating the player from the best plan after those fixes. When the player matched or beat the best: one congratulating line, no fixes.

```json
{ "over": 92, "tip": "A truck holds 8/8. ...", "remaining": 0, "lines": [
  "Swap the 1/8 in Eagle Mountain (Truck 1) with the 1/8 in South Jordan (Truck 2): saves 55 min.",
  "Move the 3/4 in Herriman from Truck 1 to Truck 2 (Truck 2 already stops in Draper, 12 min away): saves 40 min (including one dump trip).",
  "On Truck 1, do the Min in Orem after the 1/4 in Lehi: saves 12 min." ],
  "items": [{ "kind": "swap", "jobId": "j4", "jobId2": "j9", "fromTeamId": "T1", "toTeamId": "T2", "minutesSaved": 55, "lateFixed": 0, "dumpsSaved": 0, "text": "..." }] }
```
- Every line names a job as `the <size> in <city>` (plus its window, or `#2`, only when two jobs would read the same: `jobLabels(scenario)`). Up to 3 fixes, each measured on its own against the player's ORIGINAL plan (apply one alone and `minutes` drops by exactly `minutesSaved`), each on different jobs, largest saving first, each at least 3 min or fixing lateness. `items` are exactly the fixes that have a line; `remaining` is `over` minus their savings (exact when the fixes are on different trucks). Within 3 min of best: "Within 3 min of the best plan."

- For the "Best plan" map toggle use `best.result` (same shape as `evaluate`) and `best.plan`.

## Curveball (Daily and Practice)

After the planning lock-in:

```js
import { startCurveball, scoreCurveball, insertionDeltas, moveJob } from '../gauntlet/index.js'
const cb = startCurveball(scenario, lockedPlan)
// cb = { scenario: sc2, plan, frozen, job, at }
```

- Use `cb.scenario` (it now contains the new job `cb1`, unassigned in `cb.plan`) and pass `{ frozen: cb.frozen }` to `evaluate`, `insertionDeltas`, `moveJob`, `issues`, `canLockIn` from here on. `cb.at` is the fixed time (same for everyone; show `timeLabel(cb.at)`), `cb.job` the new job (show city, size, window).
- `frozen.locked = { T1: 3, ... }` is how many leading stops of each truck are driven and locked; `frozen.lockedJobIds` lists them for the "locked" styling. `insertionDeltas` only returns slots after the locked stops; `moveJob(..., { frozen })` returns `null` for a locked job or an index inside the locked part. The player may reorder or move unlocked stops freely. The cost of locked stops never changes.

```json
{ "at": 690, "locked": { "T1": 4, "T2": 5, "T3": 0, "T4": 2 },
  "lockedRoutes": { "T1": ["j8","j9","j7","j1"], "T3": [] },
  "lockedJobIds": ["j8","j9","j7","j1"],
  "dumpFixed": { "T1": 3 }, "dumpsAfter": { "T1": [false,false,false,false,false,false,true,true,false] } }
```

- Example values below are illustrative. When the new job is placed (`canLockIn(cb.scenario, plan, { frozen: cb.frozen })`; the on-time rule applies):

```js
const c = scoreCurveball(cb.scenario, cb.plan, playerPlan, cb.frozen)
// throws if a locked stop moved or a job is unplaced (the UI helpers above prevent both)
```

```json
{ "over": 12, "kind": "optimal", "line": "12 min more than the best move (Truck 3, between Riverton and West Jordan): +32 min of driving, -20 min of dump trips (adds up to 12). Stops already driven are locked.",
  "bonusLine": "Re-ordering the stops that were not yet driven could have saved 10 more min.",
  "playerSlot": { "teamId": "T2", "teamName": "Truck 2", "index": 4, "prevCity": "Riverton", "nextCity": "West Jordan" },
  "bestSlot": { "teamId": "T3", "teamName": "Truck 3", "index": 0, "prevCity": null, "nextCity": null },
  "bestInsertion": { "teamId": "T3", "index": 0, "delta": 46 }, "replanSaves": 10, "lockedStops": 11,
  "playerCost": 508, "bestCost": 496 }
```

  Also `playerResult`, `bestResult` (evaluate shapes, for the two maps), `bestPlan`, `replanPlan`. The reference is the cheapest single placement of the new job from the player's own frozen state (exact), so `over` is 0 for the best placement and can be negative if the player re-ordered the free stops to do better. The `line` is built from exact parts (driving, dump trips, waiting, overtime) that add up to `over`; for `over` 0 it says best move, for `over` < 0 "You beat our best placement ... by N min". `bonusLine` (may be `null`) is the "re-shuffle" extra, measured from the better of the two plans, so it never claims what the player already saved.
- Clock rules: a stop is locked once its truck has left the previous place for it. A truck leaves its last locked stop at `max(when it was done, cb.at)`; a truck already home (or driving home after its last dump, `frozen.atShop[teamId]`) starts any new stop from the shop. No inserted stop can arrive before `cb.at`. The new job's window is `[at, 5 pm]` ("by 5 pm").
- Final Daily total: `scoreDaily(planOver, curveOver, best.cost)` -> `{ planOver, curveOver, curveBonus, totalOver, stars, headline }`. The curveball can add to the total but never subtract: `curveOver` is `max(0, raw)` and `curveBonus` is the (unscored) compliment. Store the returned `planOver`, `curveOver`, `totalOver`, `stars`, plan cost (`evaluate(...).cost`), `best.cost` so `total_over = plan_over + curve_over` holds. Headlines say "best day".
- Final "Your plan / Best plan" maps for the day: your plan = `playerPlan` evaluated with `cb.scenario`; best = `best.plan` from the planning round (plus `c.bestPlan` for the curveball moment).

## Weekly leaderboard maths

`mountainDate(now = new Date())` -> `'YYYY-MM-DD'` in Mountain time (the Daily seed). `weekStart('2026-12-16')` -> `'2026-12-15'` (the Tuesday that starts the week). `weeklyScore([totalOver,...])` -> `{ score, days }` where score is the mean of the 3 lowest totals with missing days filled by `WEEK_PAD` (60 min), so playing more never hurts; `null` with no days. Board ties: score, then more days, then name (code-point order).

## Lessons

`lesson(n, seed)` for n = 1..4 (throws otherwise). All are solved exactly (`best.kind === 'optimal'`). 1 Same side of town (2 trucks, due by 11 am, six different cities), 2 Order of stops (1 truck), 3 Time windows (1 truck, AM/PM windows; waiting counts as minutes), 4 Truck space (2 trucks, 7 jobs of different sizes, at least one forced dump besides each truck's last-load dump, due by 2 pm). `scenario.lesson.tip` and `lessonTip(n)` are the one-sentence intro. Unlock rule (2 stars) is `scorePlan(...).stars >= 2`. Progress storage is the UI's job.

## Other exports

`solveScenario(scenario, { mode, iters, seed, init, frozen })`, `solveExact`, `makeDay(seed, { teams, jobsMin, jobsMax, kind, curveball })`, `CONFIG` (constants), `SIZE_TABLE`, `LESSON_TITLES`, `DAY_WINDOWS`, `starsFor`, `headline`.

## Assumptions the owner should confirm
Shop in Salt Lake City is every truck's start and end; all dumps are one place, West Valley City, with ESTIMATED drive times (not GPS-checked) and dump types by facility to come later; service time 15 min + 8 per eighth (+10 commercial); dumps cost 20 min; every truck dumps its last load on the way home; "TP" is 9.5/8 (a mid-job dump trip) at its real 12% share; window mix 42/27/19/12 before the feasibility filter; city mix is a placeholder until the extension syncs real cities; overtime counts double; waiting counts 1 per minute; late counts 30 per minute (only matters to the solver, because late plans cannot be locked); missing weekly days count 60 minutes.
Data notes (not changed): the GPS table has suspect rows (every Eagle Mountain row, Tooele-West Jordan 50, Pleasant Grove-Park City 70); see tests/unit/gauntlet-logic.test.mjs.

## Gauntlet 3.0 additions (builder B1; `SCENARIO_VERSION` is now 4)
**Weekday-shaped Daily.** `daily('YYYY-MM-DD')` takes trucks and job count from the Mountain weekday (`WEEKDAY_SHAPE`, `dayShape(date)` -> `{ weekday, teams, jobsMin, jobsMax }`): Sun 3, Mon 6, Tue-Thu 5, Fri 6, Sat 5 trucks, about 4.1-5.3 jobs per truck (Daily is 14-30 jobs, so the UI must handle 3-6 trucks). The real route data shows more routes per day (Mon 7.6, Tue-Thu 6.6-6.9, Fri 7.6, Sat 5.4, Sun 2.5) because some trucks run as pairs; the owner's truck counts are kept. City weights, commercial share (14%) and size mix by customer type are baked in (`CITY_WEIGHT`, `PRICE_MIX`, `TP_PRICES`; city level only). Dispatch only offers a window while it has room (`WINDOW_ROOM` jobs per truck), and late jobs in a quick plan are re-booked into the next window (up to 4 rounds); loads of more than a truck are booked before 12 pm (or 2 pm for 9.5-12 eighths).
**Big loads.** TP jobs (13% of jobs) are 9.5 to 20 eighths from their real price (`tpEighths(price)`): under $1,500 one or two loads (one mid-job dump trip), $1,500 and up three loads (two trips). A job carries `loads` (2 or 3) when it is bigger than a truck. `evaluate` returns one `midJob` dump stop per trip (`stops[i].midJob === true`, in order). `midTrips(size)` gives the trip count. Engine ctx: `jt` (trips), `jr` (load left after the last trip); `jo` is unchanged (size minus 8).
**Day condition.** `scenario.condition = { id: 'canyon-storm', label, note, mult: 1.6, cities: ['Park City', 'Heber City'] }` on about 1 Daily in 8 (`dayCondition(date)`, `STORM_RATE`), absent otherwise. Every leg that touches those cities is `Math.round(base * 1.6)`, in `evaluate`, solver, insertion slots and curveball. The UI should show `condition.label` and `condition.note` on the intro and use `legMinutes(scenario, a, b)` (not `driveMinutes`) for any leg time it prints. Lessons 8 also carries it.
**Solver.** `solveMulti(ctx, { starts, iters, seed, init, L, fix, polish, firstCheck })` and `solveScenario(sc, { starts })` (default 1, so old calls are unchanged). The Daily uses 6 starts x 20 iterations.
**Curveball reference.** `scoreCurveball` now re-plans everything not yet driven (new job and free stops, any truck) from two starts (best single placement, player's plan) and keeps the cheapest, so `over >= 0` always. `kind` is `'best-found'` (was `'optimal'`), the result has `skill: 'curveball'`, `bestInsertion.cost`, and `replanSaves` is now what the re-plan saves over the best single placement (`over === replanSaves` for a player who made the best single placement). `bonusLine` only appears for a player who already found the re-plan (`over <= 0`). `replanPlan` is always the reference plan. Lines still start "Best move:" / "N min more than the best move (...)".
**Coach.** `coach()` returns `tips: [{ text, skill }]` parallel to `lines` (skill is one of `SKILLS`: cluster, order, window, dump-timing, truck-load, overtime, far-city, curveball; `null` for the "Best plan:" recap and the matched line), `remainingLine`, and `items[k].step/skill/driveSaved/dumpMinSaved/waitSaved/overtimeSaved`. Fix lines are SEQUENTIAL: item k is measured on the plan after items 1..k-1 were made (not each alone on the original plan), so the savings add up and `remaining` is exact. New lines only state facts read off the plan (far jobs on different trucks, dump trip before a big load, trucks in the canyon on a storm day, overtime vs the best plan, lateness).
**Lessons 5-8** (`LESSON_NUMBERS`, `LESSON_TITLES[n]` = `{ title, tip, skill, pass }`, `LESSON_PASS = { 5: 8, 6: 6, 7: 5, 8: 4 }`, `lessonPassed(n, over, bestCost)` -> true/false, `null` for lessons 1-4). `pass` is the most the player may be over the best plan, in percent. 5 Far-city day trip (2 trucks, 7 jobs, two far jobs next to each other), 6 Truck+ loads (2 trucks, 6 jobs, one TP, at least 2 dumps in the best plan), 7 Curveball re-plan (2 trucks, 6 jobs, `scenario.curveball`: the UI must run the curveball stage for a lesson that has one, then score with `scoreCurveball`; pass on (planning over + curveball over) / best cost), 8 Storm day (2 trucks, 7 jobs, `scenario.condition`). All are solved exactly (`best.kind === 'optimal'`). `LESSON_COUNT` in hubLogic.js is still 4 until B2 raises it to `LESSON_NUMBERS.length`.
