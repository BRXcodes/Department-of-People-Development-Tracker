import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  recurringHabit, lessonStatus, playerRows, teamHabit, mostImproved, weekBest, weeklyDigest, appliesTo, assignmentText, assignmentDone,
  assignError, classifyManagerError, sparkPoints, SKILL_LESSON, LESSON_SKILL,
} from '../../src/gauntlet/managerLogic.js'
import { LESSON_TITLES } from '../../src/gauntlet/index.js'
// Made-up names only (the repo is public). 2026-12-22 is a Tuesday: the Gauntlet week runs Tue 12-22 to Mon 12-28.
const TODAY = '2026-12-24'
const run = (player, day, total, skills = [], best = 400) => ({ player, day, total_over: total, best_cost: best, pct_over: Math.max(0, Math.min(25, 100 * total / best)), skills, stars: 2 })
test('recurring habit needs the same tag in 3 of the last 5 runs, and shows one', () => {
  const runs = ['a', 'b', 'c', 'd', 'e'].map((x, i) => ({ day: `2026-12-1${i}`, skills: i < 3 ? ['dump-timing', 'order'] : ['order'] })).reverse()
  const h = recurringHabit(runs)
  assert.equal(h.skill, 'order'); assert.equal(h.count, 5)
  assert.equal(recurringHabit([{ skills: ['order'] }, { skills: ['order'] }]), null)
  assert.equal(recurringHabit([{ skills: ['a'] }, { skills: ['b'] }, { skills: ['c'] }]), null)
})
test('a lesson is mastered after passing on 2 different seeds', () => {
  const L = (lesson, seed, passed, player = 'Ana Test') => ({ player, lesson, seed, passed, stars: passed ? 2 : 0, created_at: '2026-12-22T10:00:00Z' })
  const s = lessonStatus([L(1, 'a', true), L(1, 'a', true), L(1, 'b', false), L(2, 'x', true), L(2, 'y', true), L(3, 'z', true, 'Ben Other')], 'anatest')
  assert.equal(s[1].mastered, false); assert.equal(s[1].seeds, 1)
  assert.equal(s[2].mastered, true)
  assert.equal(s[3], undefined)
})
test('player rows are A to Z, count this week only, and suggest the lesson for the habit', () => {
  const scores = [
    run('Zed Test', '2026-12-23', 20, ['window']), run('Zed Test', '2026-12-22', 30, ['window']), run('Zed Test', '2026-12-18', 25, ['window']), run('Zed Test', '2026-12-17', 5),
    run('ana test', '2026-12-24', 0),
  ]
  const rows = playerRows(scores, [], TODAY)
  assert.deepEqual(rows.map(r => r.player), ['ana test', 'Zed Test'])
  const z = rows[1]
  assert.equal(z.daysThisWeek, 2); assert.equal(z.runs, 4)
  assert.equal(z.habit.skill, 'window'); assert.equal(z.suggest, 3)
  assert.deepEqual(z.spark, [...z.spark]); assert.ok(z.spark.length === 4)
  assert.equal(rows[0].suggest, null)
})
test('players known only from lesson rows still show up', () => {
  const rows = playerRows([], [{ player: 'Cam Lesson', lesson: 1, seed: 'a', passed: true, stars: 3 }], TODAY)
  assert.equal(rows.length, 1); assert.equal(rows[0].runs, 0)
})
test('team habit counts each player-run once and ignores last week', () => {
  const scores = [run('A One', '2026-12-23', 10, ['dump-timing']), run('B Two', '2026-12-24', 10, ['dump-timing', 'order']), run('C Three', '2026-12-20', 10, ['order'])]
  const t = teamHabit(scores, TODAY)
  assert.equal(t.skill, 'dump-timing'); assert.equal(t.runs, 2); assert.equal(t.played, 2); assert.equal(t.weekRuns, 2)
  assert.equal(teamHabit([], TODAY).skill, null)
})
test('most improved needs 6 runs and a real gain; best day is the lowest total', () => {
  const days = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15']
  const up = days.map((d, i) => run('Dee Up', d, [40, 40, 40, 10, 10, 10][i]))
  assert.equal(mostImproved(up, TODAY).player, 'Dee Up')
  assert.equal(mostImproved(up.slice(0, 5), TODAY), null)
  assert.equal(mostImproved(days.map(d => run('Flat Out', d, 20)), TODAY), null)
  assert.equal(weekBest([run('A One', '2026-12-23', 12), run('B Two', '2026-12-24', -8)], TODAY).player, 'B Two')
  assert.equal(weekBest([], TODAY), null)
})
test('digest: names only in good news, habit is team-level, no scores per person', () => {
  const scores = [run('Bad Habit', '2026-12-23', 90, ['dump-timing']), run('Bad Habit Two', '2026-12-24', 80, ['dump-timing']), run('Star Player', '2026-12-24', -12, [])]
  const d = weeklyDigest({ today: TODAY, scoreRows: scores, rosterSize: 10 })
  assert.match(d, /Gauntlet week of Tue, Dec 22/)
  assert.match(d, /Played: 3 of 10/)
  assert.match(d, /Best day: Star Player, beat our best plan by 12 min/)
  assert.match(d, /Team habit to work on: extra dump trips \(2 runs\)/)
  assert.match(d, /Focus next week: Lesson 4, Truck space/)
  assert.doesNotMatch(d, /Bad Habit/)
  assert.match(weeklyDigest({ today: TODAY, scoreRows: [] }), /No Dailies yet this week/)
})
test('assignments: who they apply to, text, done status', () => {
  const all = { id: 1, kind: 'lesson', lesson: 3, target_type: 'everyone', due: '2026-12-27', created_at: '2026-12-22T09:00:00Z' }
  const one = { id: 2, kind: 'daily', target_type: 'person', target: 'anatest', created_at: '2026-12-22T09:00:00Z' }
  assert.equal(appliesTo(all, 'Whoever'), true)
  assert.equal(appliesTo(one, 'Ana Test'), true); assert.equal(appliesTo(one, 'Ben Test'), false)
  assert.equal(appliesTo({ ...all, archived_at: 'x' }, 'A'), false); assert.equal(appliesTo(null, 'A'), false)
  assert.equal(assignmentText(all), 'Coach picked: Lesson 3 (Time windows). Do it by Sunday.')
  assert.equal(assignmentText(one), 'Coach picked: play the Daily.')
  const lessons = [{ player: 'Ana Test', lesson: 3, passed: true, created_at: '2026-12-23T10:00:00Z' }, { player: 'Ben Test', lesson: 3, passed: true, created_at: '2026-12-20T10:00:00Z' }]
  assert.equal(assignmentDone(all, 'Ana Test', { lessonRows: lessons }), true)
  assert.equal(assignmentDone(all, 'Ben Test', { lessonRows: lessons }), false)   // passed before it was picked
  assert.equal(assignmentDone(one, 'Ana Test', { scoreRows: [run('Ana Test', '2026-12-21', 0)] }), false)
  assert.equal(assignmentDone(one, 'Ana Test', { scoreRows: [run('Ana Test', '2026-12-22', 0)] }), true)
})
test('assign form validation', () => {
  const ok = { kind: 'lesson', lesson: 3, target_type: 'everyone', target: '', note: 'x' }
  assert.equal(assignError(ok), '')
  assert.ok(assignError({ ...ok, kind: 'x' })); assert.ok(assignError({ ...ok, lesson: 99 })); assert.ok(assignError({ ...ok, target_type: 'person' }))
  assert.ok(assignError({ ...ok, note: 'x'.repeat(141) })); assert.equal(assignError({ ...ok, kind: 'daily', lesson: null }), '')
})
test('error classes for the coach functions', () => {
  assert.equal(classifyManagerError(null), 'ok')
  assert.equal(classifyManagerError({ status: 404 }), 'missing')
  assert.equal(classifyManagerError({ code: 'PGRST202' }), 'missing')
  assert.equal(classifyManagerError({ code: '42883' }), 'missing')
  assert.equal(classifyManagerError({ code: 'P0001', message: 'gauntlet manager code not set' }), 'nokey')
  assert.equal(classifyManagerError({ code: '42501', message: 'forbidden: wrong code' }), 'forbidden')
  assert.equal(classifyManagerError({ status: 500, message: 'boom' }), 'error')
})
test('lessons map to skills and back; sparkline stays inside its box', () => {
  for (const n of Object.keys(LESSON_TITLES)) assert.ok(LESSON_SKILL[n], `lesson ${n} has a skill`)
  for (const [skill, n] of Object.entries(SKILL_LESSON)) assert.ok(LESSON_TITLES[n], skill)
  const pts = sparkPoints([0, 10, 25, 3]).split(' ').map(p => p.split(',').map(Number))
  assert.equal(pts.length, 4)
  for (const [x, y] of pts) assert.ok(x >= 0 && x <= 70 && y >= 0 && y <= 22)
  assert.equal(sparkPoints([]), '')
})
// ---- the SQL file (static check, no database)
const sql = readFileSync(new URL('../../supabase/gauntlet_manager.sql', import.meta.url), 'utf8')
const code = sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n')
test('manager SQL is additive and idempotent', () => {
  assert.doesNotMatch(code, /DROP (TABLE|COLUMN|FUNCTION|VIEW)|TRUNCATE|DELETE FROM|ALTER TABLE gauntlet_scores/i)
  const tables = [...code.matchAll(/CREATE TABLE ([^(]+)\(/g)]
  assert.equal(tables.length, 3)
  for (const m of tables) assert.match(m[1], /^IF NOT EXISTS /)
  assert.equal([...code.matchAll(/CREATE POLICY "([^"]+)"/g)].every(m => code.includes(`DROP POLICY IF EXISTS "${m[1]}"`)), true)
  assert.match(code, /CREATE UNIQUE INDEX IF NOT EXISTS/)
})
test('manager SQL: no public read of individual skills, every function checks the code', () => {
  assert.doesNotMatch(code, /CREATE (OR REPLACE )?VIEW/i)
  assert.doesNotMatch(code, /GRANT\s+SELECT[^;]*ON gauntlet_scores\b/i)
  assert.doesNotMatch(code, /GRANT\s+(SELECT|UPDATE|DELETE|ALL)[^;]*ON gauntlet_lessons/i)
  assert.doesNotMatch(code, /FOR (UPDATE|DELETE|ALL)/i)
  assert.match(code, /REVOKE ALL ON gauntlet_manager_key FROM anon, authenticated/)
  assert.match(code, /REVOKE ALL ON FUNCTION gauntlet_manager_ok\(TEXT\) FROM PUBLIC, anon, authenticated/)
  const fns = code.split(/CREATE OR REPLACE FUNCTION /).slice(1).filter(f => !f.startsWith('gauntlet_manager_ok') && !f.startsWith('gauntlet_lessons_flood'))  // internal helpers
  assert.equal(fns.length, 4)
  for (const f of fns) { assert.match(f, /SECURITY DEFINER SET search_path = public/); assert.match(f, /PERFORM gauntlet_manager_ok\(p_code\)/) }
  assert.doesNotMatch(code, /INSERT INTO gauntlet_manager_key/)    // the code itself never lives in the file
  assert.match(code, /sha256\(convert_to\(p_code/)
})
test('manager SQL: operators may only insert lessons and only read active assignments', () => {
  assert.match(code, /GRANT INSERT \(player, lesson, seed, stars, passed\) ON gauntlet_lessons TO anon/)
  assert.match(code, /FOR SELECT TO anon, authenticated USING \(archived_at IS NULL\)/)
  assert.match(code, /lesson INT NOT NULL CHECK \(lesson BETWEEN 1 AND 8\)/)
})
