import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { columnMissing } from '../../src/fleetLogic.js'
import { softRemove, resetSoftDeleteProbe } from '../../src/softDelete.js'
const ctx = { self: { addEventListener() {}, location: { origin: 'x' } }, caches: {}, console }
vm.createContext(ctx)
vm.runInContext(readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8') + '\nthis.h = { isCacheableAsset, isHtml, shellUsableOnSlow, SHELL_MAX_AGE }', ctx)
const h = ctx.h
test('sw: only real JS/CSS under /assets/ is cached, never HTML', () => {
  assert.equal(h.isCacheableAsset('/assets/a.js', 'text/javascript; charset=utf-8'), true)
  assert.equal(h.isCacheableAsset('/assets/a.css', 'text/css'), true)
  assert.equal(h.isCacheableAsset('/assets/a.js', 'text/html; charset=utf-8'), false)
  assert.equal(h.isCacheableAsset('/assets/a.js', ''), false)
  assert.equal(h.isCacheableAsset('/icons/i.png', 'text/html'), false)
  assert.equal(h.isCacheableAsset('/fonts/f.woff2', 'font/woff2'), true)
  assert.equal(h.isCacheableAsset('/other/x.js', 'text/javascript'), false)
})
test('sw: shell is only served on a slow network while recent', () => {
  const now = 1e12
  assert.equal(h.shellUsableOnSlow(now - 1000, now), true)
  assert.equal(h.shellUsableOnSlow(now - h.SHELL_MAX_AGE - 1, now), false)
  assert.equal(h.shellUsableOnSlow(NaN, now), false)
  assert.equal(h.isHtml('text/html; charset=utf-8'), true)
  assert.equal(h.isHtml('application/json'), false)
})
test('columnMissing: only a missing-column answer counts', () => {
  assert.equal(columnMissing(null), false)
  assert.equal(columnMissing({ message: 'TypeError: Failed to fetch' }), false)
  assert.equal(columnMissing({ message: 'column tasks.down does not exist' }), true)
  assert.equal(columnMissing({ code: '42703', message: 'x' }), true)
  assert.equal(columnMissing({ message: 'Internal server error' }), false)
})
test('softRemove: without the column, deletes only after confirmHard says yes', async () => {
  const log = []
  const sb = { from: () => ({
    update: () => ({ in: async () => ({ error: { message: 'column removed_at does not exist' } }) }),
    delete: () => ({ in: async () => { log.push('delete'); return { error: null } } }) }) }
  resetSoftDeleteProbe()
  const no = await softRemove(sb, 'members', ['a'], 'T', async () => false)
  assert.equal(no.cancelled, true); assert.deepEqual(log, [])
  const yes = await softRemove(sb, 'members', ['a'], 'T', async () => true)
  assert.equal(yes.error, null); assert.deepEqual(log, ['delete'])
})
