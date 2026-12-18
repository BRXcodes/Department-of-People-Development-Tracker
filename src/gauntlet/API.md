# Gauntlet engine API (for the UI builders)

Code: `src/gauntlet/` in team-manager. Import everything from `../gauntlet/index.js` (relative `.js` imports, no React, no network, no new dependencies). Everything is plain JSON in, plain JSON out. Never mutate a scenario or plan; every helper returns a new object. Times are minutes since midnight (`480` = 8:00 am), sizes are eighths of a truck, costs are whole minutes.

## Concepts

- **Single home base**: every truck starts at 8:00 am and ends at the shop in Salt Lake City. Trucks are `T1`..`Tn`, named "Truck 1".. (identical to each other).
- **Plan** (what the UI edits): `{ routes: [{ teamId: 'T1', jobIds: ['j3','j7'] }, ...] }`. Order in `jobIds` is the stop order. Dumps are never in the plan; the engine adds them.
- **Cost** = drive minutes + dump minutes (20 each) + 2 x overtime minutes (after 6:00 pm) + 30 x late minutes. Show `minutes` (= cost without the late penalty) in the sticky bar; a plan with late arrivals cannot be locked in anyway.
- **Late** = arriving after the window closes. Arriving early waits (`wait`). **Auto dumps**: when the next job would take a truck past 8/8, the cheapest dump (Transfer station in Salt Lake City, or Republic in West Jordan, whichever adds the least drive) is inserted. There is no dump after a truck's last job.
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

Timing (node 24 on the dev Mac; a phone is about 3-4x slower): `daily()` about 200 ms (p95 250), `practice()` about 65 ms, lessons under 10 ms. Call `daily()` from a `setTimeout`/after first paint behind a "Building today's day..." state, then cache the `{scenario, best}` in memory.

Scenario (abridged, lesson 4):

```json
{
  "v": 2, "kind": "lesson", "seed": "lesson4-1", "franchise": "slc", "title": "Lesson 4: Truck space",
  "shop": { "city": "Salt Lake City" }, "startMin": 480, "shiftEnd": 1080, "cap": 8,
  "teams": [{ "id": "T1", "name": "Truck 1" }, { "id": "T2", "name": "Truck 2" }],
  "jobs": [
    { "id": "j1", "city": "Orem", "size": 2, "sizeLabel": "1/4", "price": 378, "type": "residential", "svc": 31, "window": [480, 840] },
    { "id": "j2", "city": "Murray", "size": 1, "sizeLabel": "1/8", "price": 258, "type": "residential", "svc": 23, "window": [480, 840] }
  ],
  "dumpSites": [
    { "id": "transfer", "name": "Transfer station", "city": "Salt Lake City" },
    { "id": "republic", "name": "Republic", "city": "West Jordan" }
  ],
  "lesson": { "n": 4, "title": "Truck space", "tip": "A truck holds 8/8. ..." }
}
```

- `kind`: `'daily' | 'practice' | 'lesson'`. Lessons carry `lesson: { n, title, tip }`. Days (daily, practice) carry `curveball: { at, job }` (job id `cb1`, not in `jobs`).
- Job: `size` in eighths (`sizeLabel` for display, `price` may be `null` for "<Min"), `type`, `svc` service minutes, `window: [open, close]` or absent for "anytime". Day windows are 2 hours: 8-10, 10-12, 12-2, 2-4. Lesson windows: lesson 1 `[480,660]` (due by 11 am), lesson 3 morning `[480,720]` / afternoon `[720,960]`, lesson 4 `[480,840]`. `windowLabel(win)` gives "8–10 am". `timeLabel(min)` gives "9:30 am".
- Real-sized days: Daily = 5 trucks, 20-24 jobs (decision: about 22 jobs keeps a phone session at 3-5 minutes while keeping real teams of 4-5 stops); Practice = 4 trucks, 14-18 jobs. Real size mix, 14% commercial.
- Drawing the map: `CITY_COORDS[city] = [lat, lng]`, `SHOP_CITY`, `DUMP_SITES` (each with `city`), `DRIVE_TIMES`/`driveMinutes(a, b)`.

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
      { "kind": "dump", "siteId": "republic", "name": "Republic", "city": "West Jordan", "driveMin": 31, "arrive": 640, "depart": 660, "load": 8 }
    ]
  }],
  "unassigned": [],
  "issues": [],
  "canLockIn": true
}
```

- `stops` is the timeline in order, with dumps already inserted. `load` is the truck load in eighths after that job (`6` means "6/8"; for a dump it is the load just before dumping). `arrive` is when the truck reaches the place, `start` is when work starts (after any `wait`), `late` is minutes past the window close.
- `teams[i].finish` is when the truck is back at the shop.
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
{ "over": 15632, "tip": "A truck holds 8/8. ...", "lines": [
  "You made 3 dump trips and the best plan makes 1. Each dump costs the drive plus 20 min, so fill a truck close to 8/8 before it dumps.",
  "Move Heber City from Truck 1 to Truck 2: fixes 351 min of lateness.",
  "On Truck 1, do Orem after Saratoga Springs: saves 53 min." ] }
```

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
{ "over": 12, "kind": "optimal", "line": "12 min more than the best move (Truck 3, between Riverton and West Jordan): Riverton to Murray to West Jordan is a 41 min detour vs 29 min for Truck 3. You can't undo miles already driven.",
  "bonusLine": "Re-ordering the stops that were left could have saved 10 more min.",
  "playerSlot": { "teamId": "T2", "teamName": "Truck 2", "index": 4, "prevCity": "Riverton", "nextCity": "West Jordan" },
  "bestSlot": { "teamId": "T3", "teamName": "Truck 3", "index": 0, "prevCity": null, "nextCity": null },
  "bestInsertion": { "teamId": "T3", "index": 0, "delta": 46 }, "replanSaves": 10, "lockedStops": 11,
  "playerCost": 508, "bestCost": 496 }
```

  Also `playerResult`, `bestResult` (evaluate shapes, for the two maps), `bestPlan`, `replanPlan`. The reference is the cheapest single placement of the new job from the player's own frozen state (exact), so `over` is 0 for the best placement and can be negative if the player re-ordered the free stops to do better. `bonusLine` (may be `null`) is the "re-shuffle" extra.
- Final Daily total: `scoreDaily(planOver, curveOver, best.cost)` -> `{ planOver, curveOver, totalOver, stars, headline }`. Store `planOver`, `curveOver`, `totalOver`, `stars`, plan cost (`evaluate(...).cost`), `best.cost`.
- Final "Your plan / Best plan" maps for the day: your plan = `playerPlan` evaluated with `cb.scenario`; best = `best.plan` from the planning round (plus `c.bestPlan` for the curveball moment).

## Weekly leaderboard maths

`mountainDate(now = new Date())` -> `'YYYY-MM-DD'` in Mountain time (the Daily seed). `weekStart('2026-12-16')` -> `'2026-12-15'` (the Tuesday that starts the week). `weeklyScore([totalOver,...])` -> `{ score, days }` where score is the mean of the 3 lowest totals (all of them if fewer than 3), `null` with no days.

## Lessons

`lesson(n, seed)` for n = 1..4 (throws otherwise). All are solved exactly (`best.kind === 'optimal'`). 1 Same side of town (2 trucks, due by 11 am), 2 Order of stops (1 truck), 3 Time windows (1 truck, AM/PM windows), 4 Truck space (2 trucks, 7 jobs of different sizes, forced dump, due by 2 pm). `scenario.lesson.tip` and `lessonTip(n)` are the one-sentence intro. Unlock rule (2 stars) is `scorePlan(...).stars >= 2`. Progress storage is the UI's job.

## Other exports

`solveScenario(scenario, { mode, iters, seed, init, frozen })`, `solveExact`, `makeDay(seed, { teams, jobsMin, jobsMax, kind, curveball })`, `CONFIG` (constants), `SIZE_TABLE`, `LESSON_TITLES`, `DAY_WINDOWS`, `starsFor`, `headline`.

## Assumptions the owner should confirm

Shop in Salt Lake City is every truck's start and end; dump sites (Transfer station in Salt Lake City, Republic in West Jordan); service time 15 min + 8 per eighth (+10 commercial); dumps cost 20 min; no dump after the last job; "TP" modelled as a full truck (8/8) with half its real share; city mix is a placeholder until the extension syncs real cities; overtime counts double; late counts 30 per minute (only matters to the solver, because late plans cannot be locked).
