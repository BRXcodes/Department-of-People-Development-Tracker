// Gauntlet hub: weekly board, ranks, lesson progress, names, save helpers.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildBoard, normName, sameName, lessonStars, lessonPasses, isUnlocked, recordLesson, lessonPassed, safeParse, playerKey, rowPct, bandOf,
  myWeek, weekRows, buildScoreRow, classifySaveError, pendingScores, pruneDone, DEFAULT_PASS_PCT,
} from '../../src/gauntlet/hubLogic.js'
import { dayPct, weeklyScore, rankBand, nextBandLine, BANDS, DAY_CAP_PCT } from '../../src/gauntlet/score.js'
test('names are trimmed, collapsed, capped and compared ignoring case', () => {
  assert.equal(normName('  Sam   Test '), 'Sam Test')
  assert.equal(normName('x'.repeat(60)).length, 40)
  assert.ok(sameName('sam test', 'Sam  Test'))
  assert.ok(!sameName('', ''))
  assert.equal(playerKey('Sam \u200B Lee'), 'samlee')   // same key the database computes
})
test('a Daily is percent over best, capped at 25, never below 0', () => {
  assert.equal(dayPct(50, 1000), 5)
  assert.equal(dayPct(333, 1000), DAY_CAP_PCT)
  assert.equal(dayPct(-80, 1000), 0)
  assert.equal(dayPct(12, 700), 1.7)
  assert.equal(rowPct({ pct_over: '7.5' }), 7.5)
  assert.equal(rowPct({ total_over: 100, best_cost: 1000 }), 10)
  assert.ok(Number.isNaN(rowPct({ total_over: 100 })))
})
test('weekly score: best 3 average (or best 2 when lower), no penalty, 2 Dailies to qualify', () => {
  assert.deepEqual(weeklyScore([20, 5, 10, 25]), { score: 7.5, days: 4, qualified: true, counted: 2 })
  assert.equal(weeklyScore([8]).qualified, false)
  assert.equal(weeklyScore([8, 9]).qualified, true)
  // a bad extra Daily never hurts
  assert.equal(weeklyScore([5, 5, 5, 25]).score, 5)
  assert.deepEqual(weeklyScore([5, 6, 25]), { score: 5.5, days: 3, qualified: true, counted: 2 }) // a weak 3rd Daily is not counted when it would hurt
})
test('weekly board: names listed, qualified first by score, the rest "not qualified yet"; one Daily per day counts', () => {
  const rows = [
    { player: 'Ann Tester', day: '2026-12-16', pct_over: 4 }, { player: 'ann tester', day: '2026-12-17', pct_over: 6 },
    { player: 'Ann  Tester', day: '2026-12-17', pct_over: 0 },         // same person, same day: ignored
    { player: 'Bo Sample', day: '2026-12-16', pct_over: 1 },
    { player: 'Cy Demo', day: '2026-12-16', pct_over: 20 }, { player: 'Cy Demo', day: '2026-12-17', pct_over: 12 },
    { player: '', day: '2026-12-16', pct_over: 1 }, { player: 'Bad Row', day: '2026-12-16', pct_over: null },
  ]
  const b = buildBoard(rows, 'cy demo')
  assert.deepEqual(b.rows.map(r => r.player), ['Ann Tester', 'Cy Demo', 'Bo Sample'])
  assert.deepEqual(b.rows.map(r => r.qualified), [true, true, false])
  assert.equal(b.rows[0].score, 5)
  assert.equal(b.rows[1].score, 16)
  assert.equal(b.me.player, 'Cy Demo')
  assert.ok(b.me.isMe)
  assert.equal(buildBoard([], 'Nobody').me, null)
  assert.equal(buildBoard(undefined, 'x').rows.length, 0)
})
test('week rows keep only this Tuesday-to-Monday week', () => {
  const rows = [{ day: '2026-12-14' }, { day: '2026-12-15' }, { day: '2026-12-21' }, { day: '2026-12-22' }]
  assert.deepEqual(weekRows(rows, '2026-12-17').map(r => r.day), ['2026-12-15', '2026-12-21'].filter(d => d <= '2026-12-17'))
  assert.deepEqual(weekRows(rows, '2026-12-21').map(r => r.day), ['2026-12-15', '2026-12-21'])
})
test('rank bands come from the median of the last 10 Dailies', () => {
  const r = (n, v) => Array(n).fill(v)
  assert.equal(rankBand([]).band, 'Rookie')
  assert.equal(rankBand(r(2, 0)).band, 'Rookie')           // needs 3 Dailies
  assert.equal(rankBand(r(3, 24)).band, 'Driver')
  assert.equal(rankBand(r(5, 15)).band, 'Dispatcher')
  assert.equal(rankBand(r(5, 15.1)).band, 'Driver')
  assert.equal(rankBand(r(7, 8)).band, 'Senior Dispatcher')
  assert.equal(rankBand(r(6, 1)).band, 'Dispatcher')       // too few Dailies for Senior
  assert.equal(rankBand(r(10, 4)).band, 'Route Master')
  assert.equal(rankBand([...r(4, 0), ...r(6, 25)]).band, 'Driver') // median of 10 is 25
  assert.equal(rankBand([...r(5, 0), ...r(5, 25)]).median, 12.5)
  assert.equal(rankBand([2, 99, 99, 99, 99, 99, 99, 99, 99, 99, 0, 0, 0, 0, 0, 0]).days, 10) // only the newest 10 count
  assert.deepEqual(BANDS.map(b => b.name), ['Rookie', 'Driver', 'Dispatcher', 'Senior Dispatcher', 'Route Master'])
  assert.match(nextBandLine(rankBand(r(3, 20))), /Dispatcher: play 2 more Daily days and get your typical day under 15%/)
  assert.match(nextBandLine(rankBand(r(10, 1))), /top band/)
})
test('band of a player uses their last 10 days from all rows', () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ player: 'Sam Lee', day: `2026-11-${String(10 + i).padStart(2, '0')}`, pct_over: i < 2 ? 25 : 3 }))
  assert.equal(bandOf(rows, 'sam  lee').band, 'Route Master')   // the 2 old bad days fall out of the window
  assert.equal(bandOf(rows, 'Other').band, 'Rookie')
  assert.equal(myWeek([], 'x').line, 'Play 2 Dailies this week to qualify.')
  assert.match(myWeek([{ player: 'x', day: 'd1', pct_over: 5 }], 'x').line, /1 more Daily/)
  assert.match(myWeek([{ player: 'x', day: 'd1', pct_over: 5 }, { player: 'x', day: 'd2', pct_over: 7 }], 'x').line, /^6% over best this week/)
})
test('lessons unlock after two passes on different seeds, keep best stars, and read old saves', () => {
  let p = {}
  assert.ok(isUnlocked(p, 1))
  assert.ok(!isUnlocked(p, 2))
  assert.ok(lessonPassed(9, 100) && !lessonPassed(11, 100))        // default bar 10%
  assert.ok(lessonPassed(11, 100, 12) && !lessonPassed(11, 100, 8)) // the lesson's own bar
  assert.equal(DEFAULT_PASS_PCT, 10)
  p = recordLesson(p, 1, 3, { seed: '5', over: 4, bestCost: 100, pass: 8 })
  assert.ok(!isUnlocked(p, 2))
  p = recordLesson(p, 1, 3, { seed: '5', over: 0, bestCost: 100, pass: 8 })   // same seed does not count twice
  assert.equal(lessonPasses(p, 1), 1)
  p = recordLesson(p, 1, 1, { seed: '6', over: 30, bestCost: 100, pass: 8 })  // a miss adds nothing
  assert.equal(lessonPasses(p, 1), 1)
  p = recordLesson(p, 1, 2, { seed: '6', over: 8, bestCost: 100, pass: 8 })
  assert.ok(isUnlocked(p, 2))
  assert.equal(lessonStars(p, 1), 3)                                      // a worse replay never lowers stars
  assert.equal(lessonStars({ 1: 'junk' }, 1), 0)
  assert.equal(lessonStars(null, 3), 0)
  assert.ok(isUnlocked({ 1: 2 }, 2))                                      // old save: 2 stars had unlocked it
  assert.ok(!isUnlocked({ 1: 1 }, 2))
  assert.equal(recordLesson({ 1: 2 }, 1, 1)[1].stars, 2)
})
test('score row carries the new fields; sizes and tags are bounded', () => {
  const row = buildScoreRow(' Sam   Lee ', { day: '2026-12-16', planOver: 40, curveOver: 10, totalOver: 50, stars: 2, planCost: 940, bestCost: 900, overtime: 12, dumps: 3, skills: ['Order', 'order', 'win dow!'], plan: { p: [['j1']], c: [['j1']] } })
  assert.equal(row.player, 'Sam Lee')
  assert.equal(row.pct_over, 5.6)
  assert.deepEqual(row.skills, ['order', 'window'])
  assert.equal(row.plan_cost, row.best_cost + row.plan_over)
  assert.equal(row.total_over, row.plan_over + row.curve_over)
  assert.equal(row.overtime_min, 12); assert.equal(row.dump_count, 3)
  assert.equal(buildScoreRow('A', { day: 'd', planOver: 0, curveOver: 0, totalOver: 0, stars: 3, planCost: 1, bestCost: 1 }).plan, undefined)
})
test('save errors: 404 is "missing", duplicates count as saved, refusals are not retried, the rest is retried', () => {
  assert.equal(classifySaveError(null), 'saved')
  assert.equal(classifySaveError({ code: '23505' }), 'duplicate')
  assert.equal(classifySaveError({ status: 404 }), 'missing')
  assert.equal(classifySaveError({ code: 'PGRST205', message: 'Could not find the table' }), 'missing')
  assert.equal(classifySaveError({ code: '42501', message: 'new row violates row-level security policy' }), 'rejected')
  assert.equal(classifySaveError({ code: '23514' }), 'rejected')
  assert.equal(classifySaveError({ message: 'Failed to fetch' }), 'error')
})
test('unsent scores are kept and listed for retry; pruning never drops them', () => {
  const done = { 'd1|a': { saved: false }, 'd2|a': { saved: true }, 'd3|a': { saved: false, rejected: true } }
  assert.deepEqual(pendingScores(done).map(x => x.key), ['d1|a'])
  const big = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`2026-11-${String(i + 1).padStart(2, '0')}|a`, { saved: i !== 0 }]))
  const pruned = pruneDone(big)
  assert.ok('2026-11-01|a' in pruned)           // unsaved and old: kept
  assert.equal(Object.keys(pruned).length, 15)
})
test('safeParse falls back on bad JSON', () => {
  assert.deepEqual(safeParse('{oops', { a: 1 }), { a: 1 })
  assert.deepEqual(safeParse(null, {}), {})
  assert.deepEqual(safeParse('{"a":2}', {}), { a: 2 })
})
