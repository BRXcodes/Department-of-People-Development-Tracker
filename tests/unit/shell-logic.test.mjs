import test from 'node:test'
import assert from 'node:assert/strict'
import { nextCompletion, applyCompletion, mergeCompletions, fetchAllRows, uniqueByName } from '../../src/taskLogic.js'
import { validateFeedback, filterInbox, countNew, isMissingTable, feedbackAsText, FEEDBACK_MAX } from '../../src/feedbackLogic.js'
import { toast, subscribeToasts } from '../../src/toast.js'

test('completion cycle is one call per step and never delete-then-insert', () => {
  assert.deepEqual(nextCompletion(undefined), { op: 'insert', status: 'done' })
  assert.deepEqual(nextCompletion('done'), { op: 'update', status: 'missed' })
  assert.deepEqual(nextCompletion('missed'), { op: 'delete', status: null })
})
test('applyCompletion sets and clears without mutating', () => {
  const tasks = [{ id: 1, completions: { a: 'done' } }, { id: 2, completions: {} }]
  const set = applyCompletion(tasks, 1, 'b', 'missed')
  assert.deepEqual(set[0].completions, { a: 'done', b: 'missed' })
  assert.deepEqual(tasks[0].completions, { a: 'done' })
  assert.deepEqual(applyCompletion(set, 1, 'a', null)[0].completions, { b: 'missed' })
  assert.equal(set[1], tasks[1])
})
test('mergeCompletions', () => {
  const out = mergeCompletions([{ id: 't1', member_id: 'm' }], [{ task_id: 't1', day: 'd', status: null }, { task_id: 'zz', day: 'd' }])
  assert.equal(out[0].memberId, 'm')
  assert.deepEqual(out[0].completions, { d: 'done' })
})
test('fetchAllRows pages past the cap and stops on short page', async () => {
  const calls = []
  const rows = await fetchAllRows(async (from, to) => { calls.push([from, to]); return { data: Array.from({ length: from >= 4 ? 1 : 2 }, (_, i) => from + i) } }, 2)
  assert.deepEqual(rows, [0, 1, 2, 3, 4])
  assert.deepEqual(calls, [[0, 1], [2, 3], [4, 5]])
  await assert.rejects(fetchAllRows(async () => ({ error: new Error('x') })))
})
test('uniqueByName', () => assert.equal(uniqueByName([{ name: 'a' }, { name: 'a' }, { name: 'b' }]).length, 2))

test('validateFeedback', () => {
  assert.equal(validateFeedback({ message: '   ' }).ok, false)
  assert.equal(validateFeedback({ message: 'x'.repeat(FEEDBACK_MAX + 1) }).ok, false)
  const r = validateFeedback({ kind: 'weird', category: 'nope', author: '  Sam ', message: ' hi ' })
  assert.deepEqual(r.value, { kind: 'idea', category: 'other', author: 'Sam', message: 'hi' })
  assert.equal(validateFeedback({ kind: 'bug', message: 'x', author: '' }).value.author, null)
})
test('inbox filter and ordering', () => {
  const rows = [
    { id: 1, status: 'done', kind: 'idea', created_at: '2026-01-03' },
    { id: 2, status: 'seen', kind: 'bug', created_at: '2026-01-02' },
    { id: 3, status: 'new', kind: 'idea', created_at: '2026-01-01' },
    { id: 4, kind: 'bug', created_at: '2026-01-04' },
  ]
  assert.deepEqual(filterInbox(rows).map(r => r.id), [4, 3, 2])
  assert.deepEqual(filterInbox(rows, { status: 'all', kind: 'bug' }).map(r => r.id), [4, 2])
  assert.deepEqual(filterInbox(rows, { status: 'done' }).map(r => r.id), [1])
  assert.equal(countNew(rows), 2)
})
test('isMissingTable', () => {
  assert.ok(isMissingTable({ code: '42P01', message: 'relation "app_feedback" does not exist' }))
  assert.ok(isMissingTable({ code: 'PGRST205', message: "Could not find the table 'public.app_feedback' in the schema cache" }))
  assert.ok(!isMissingTable({ message: 'network down' }))
  assert.ok(!isMissingTable(null))
  assert.match(feedbackAsText({ kind: 'bug', message: 'm', page: 'eod' }), /BUG/)
})
test('toast bus', () => {
  const got = []
  const off = subscribeToasts(t => got.push(t))
  toast('hi'); off(); toast('ignored')
  assert.equal(got.length, 1)
  assert.equal(got[0].message, 'hi')
})

import { splitForNewWeek } from '../../src/taskLogic.js'
test('New Week keeps future-dated tasks only', () => {
  const tasks = [
    { id: 1, days: ['Monday', 'Friday'] },
    { id: 2, days: ['2026-12-20'] },
    { id: 3, days: ['2026-12-21', '2026-12-22'] },
    { id: 4, days: [] },
    { id: 5 },
  ]
  const r = splitForNewWeek(tasks, '2026-12-21')
  assert.deepEqual(r.keep.map(t => t.id), [3])
  assert.deepEqual(r.clear.map(t => t.id), [1, 2, 4, 5])
})
