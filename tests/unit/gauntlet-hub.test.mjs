// Gauntlet hub: weekly board, lesson progress, names.
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildBoard, normName, sameName, lessonStars, isUnlocked, recordLesson, safeParse } from '../../src/gauntlet/hubLogic.js'

test('names are trimmed, collapsed, capped and compared ignoring case', () => {
  assert.equal(normName('  Sam   Test '), 'Sam Test')
  assert.equal(normName('x'.repeat(60)).length, 40)
  assert.ok(sameName('sam test', 'Sam  Test'))
  assert.ok(!sameName('', ''))
})

test('weekly board: mean of the best 3 totals, days played, ranked low to high', () => {
  const rows = [
    { player: 'Ann Tester', total_over: 10 }, { player: 'ann tester', total_over: 20 },
    { player: 'Ann Tester', total_over: 30 }, { player: 'Ann Tester', total_over: 500 },
    { player: 'Bo Sample', total_over: 5 },
    { player: 'Cy Demo', total_over: 20 }, { player: 'Di Mock', total_over: 20 },
    { player: '', total_over: 1 }, { player: 'Bad Row', total_over: null },
  ]
  const b = buildBoard(rows, 'cy demo')
  // missing days count as +60: Bo (5 + 60 + 60) / 3 = 41.7, Cy and Di (20 + 60 + 60) / 3 = 46.7 (name breaks the tie)
  assert.deepEqual(b.rows.map(r => r.player), ['Ann Tester', 'Bo Sample', 'Cy Demo', 'Di Mock'])
  assert.equal(b.rows[0].score, 20)      // (10 + 20 + 30) / 3
  assert.equal(b.rows[0].days, 4)
  assert.equal(b.rows[1].score, 41.7)
  assert.deepEqual(b.rows.map(r => r.rank), [1, 2, 3, 3]) // equal score and days share a rank
  assert.equal(b.me.player, 'Cy Demo')
  assert.ok(b.me.isMe)
})

test('weekly board: top 10 plus the player when outside it, empty is fine', () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({ player: `P${i}`, total_over: i }))
  const b = buildBoard(rows, 'P12')
  assert.equal(b.top.length, 10)
  assert.equal(b.me.rank, 13)
  assert.ok(!b.top.includes(b.me))
  const e = buildBoard([], 'Nobody')
  assert.deepEqual(e.rows, [])
  assert.equal(e.me, null)
  assert.equal(buildBoard(undefined, 'x').rows.length, 0)
})

test('lessons unlock at 2 stars and keep the best stars', () => {
  let p = {}
  assert.ok(isUnlocked(p, 1))
  assert.ok(!isUnlocked(p, 2))
  p = recordLesson(p, 1, 1)
  assert.ok(!isUnlocked(p, 2))
  p = recordLesson(p, 1, 2)
  assert.ok(isUnlocked(p, 2))
  p = recordLesson(p, 1, 1)               // a worse replay never lowers it
  assert.equal(lessonStars(p, 1), 2)
  assert.equal(lessonStars({ 1: 'junk' }, 1), 0)
  assert.equal(lessonStars(null, 3), 0)
})

test('safeParse falls back on bad JSON', () => {
  assert.deepEqual(safeParse('{oops', { a: 1 }), { a: 1 })
  assert.deepEqual(safeParse(null, {}), {})
  assert.deepEqual(safeParse('{"a":2}', {}), { a: 2 })
})
