import assert from 'node:assert/strict'
import { checkEntry, isUnlocked, unlockUntil, GATE_DAYS } from '../../src/gateLogic.js'
assert.equal(checkEntry('69', '6969'), 'more')
assert.equal(checkEntry('6969', '6969'), 'ok')
assert.equal(checkEntry('1234', '6969'), 'wrong')
const now = Date.parse('2026-12-17T12:00:00Z')
const until = unlockUntil(now)
assert.equal(until - now, GATE_DAYS * 86400000)
assert.equal(isUnlocked(String(until), now + 29 * 86400000), true)   // day 29: still open
assert.equal(isUnlocked(String(until), now + 31 * 86400000), false)  // day 31: asks again
assert.equal(isUnlocked(null, now), false); assert.equal(isUnlocked('junk', now), false)
console.log('gate tests pass')
