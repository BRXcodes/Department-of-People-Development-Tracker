import test from 'node:test'
import assert from 'node:assert/strict'
import { denverWall } from '../../src/dates.js'
test('denverWall shows the Denver wall clock in local fields', () => {
  const w = denverWall(new Date('2026-12-16T03:30:00Z')) // 20:30 on Dec 15 in Denver (MST)
  assert.deepEqual([w.getFullYear(), w.getMonth(), w.getDate(), w.getHours(), w.getMinutes()], [2026, 11, 15, 20, 30])
})
