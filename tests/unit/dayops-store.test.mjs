import test from 'node:test'
import assert from 'node:assert/strict'
import { savePlan, keepMine, fetchPlanRow } from '../../src/dayOpsStore.js'

// Minimal fake of the Supabase query builder over one in-memory day_plans table.
function fakeDb(rows = {}, opts = {}) {
  const log = []
  const db = {
    log, rows,
    from(table) {
      const q = { table, filters: {}, op: null, payload: null }
      const run = () => {
        log.push({ table, op: q.op, payload: q.payload, filters: { ...q.filters } })
        if (opts.error) return { data: null, error: { message: opts.error } }
        if (q.op === 'insert') {
          if (table === 'day_plans' && rows[q.payload.day]) return { error: { message: 'duplicate key value violates unique constraint' } }
          if (table === 'day_plans') rows[q.payload.day] = { ...q.payload }
          return { error: null }
        }
        if (q.op === 'update') {
          const r = rows[q.filters.day]
          if (!r || r.version !== q.filters.version) return { data: [], error: null }
          Object.assign(r, q.payload)
          return { data: [{ version: r.version }], error: null }
        }
        if (q.op === 'delete') return { error: null }
        const r = rows[q.filters.day]
        return { data: table === 'day_plans' ? (r ? [r] : []) : [{ id: 1 }], error: null }
      }
      const api = {
        insert(p) { q.op = 'insert'; q.payload = p; return Promise.resolve(run()) },
        update(p) { q.op = 'update'; q.payload = p; return api },
        delete() { q.op = 'delete'; return api },
        select() { q.op = q.op || 'select'; return api },
        eq(k, v) { q.filters[k] = v; return api },
        limit() { return api },
        then(res, rej) { return Promise.resolve(run()).then(res, rej) },
      }
      return api
    },
  }
  return db
}

test('savePlan: first save inserts version 1', async () => {
  const db = fakeDb()
  assert.deepEqual(await savePlan(db, '2026-12-20', { routes: [] }, null), { ok: true, version: 1 })
  assert.equal(db.rows['2026-12-20'].version, 1)
})
test('savePlan: insert when someone else inserted first is a conflict', async () => {
  const db = fakeDb({ '2026-12-20': { day: '2026-12-20', version: 1, plan: {} } })
  assert.deepEqual(await savePlan(db, '2026-12-20', { routes: [] }, null), { conflict: true })
})
test('savePlan: update bumps the version; a stale version is a conflict', async () => {
  const db = fakeDb({ d: { day: 'd', version: 3, plan: {} } })
  assert.deepEqual(await savePlan(db, 'd', { routes: [1] }, 3), { ok: true, version: 4 })
  assert.deepEqual(await savePlan(db, 'd', { routes: [2] }, 3), { conflict: true })
  assert.deepEqual(db.rows.d.plan, { routes: [1] }, 'stale save did not overwrite')
})
test('savePlan: server error is returned, not thrown', async () => {
  const r = await savePlan(fakeDb({}, { error: 'boom' }), 'd', { routes: [] }, 2)
  assert.equal(r.error.message, 'boom')
})
test('keepMine: saves my plan over the newer server version', async () => {
  const db = fakeDb({ d: { day: 'd', version: 7, plan: { routes: ['theirs'] } } })
  const r = await keepMine(db, 'd', { routes: ['mine'] })
  assert.deepEqual(r, { ok: true, version: 8 })
  assert.deepEqual(db.rows.d.plan, { routes: ['mine'] })
})
test('keepMine: row gone means insert; error is surfaced', async () => {
  const db = fakeDb()
  assert.deepEqual(await keepMine(db, 'd', { routes: [] }), { ok: true, version: 1 })
  assert.ok((await keepMine(fakeDb({}, { error: 'down' }), 'd', {})).error)
})
test('fetchPlanRow: null row when nothing saved', async () => {
  assert.deepEqual(await fetchPlanRow(fakeDb(), 'd'), { row: null })
})