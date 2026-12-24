import test from 'node:test'
import assert from 'node:assert/strict'
import { streakDays, attPoints, toDayStr, todayStart } from '../../src/hqLogic.js'

const dayOffset = n => { const d = todayStart(); d.setDate(d.getDate() + n); return toDayStr(d) }

test('streakDays ignores future-dated incidents', () => {
  assert.equal(streakDays([{ date: dayOffset(10) }]), Infinity)
  assert.equal(streakDays([{ date: dayOffset(10) }, { date: dayOffset(-5) }]), 5)
  assert.equal(streakDays([]), Infinity)
})
test('attPoints uses stored points first', () => {
  assert.equal(attPoints([{ type: 'late', points: 3 }, { type: 'ncns' }, { type: 'weird' }]), 13)
})