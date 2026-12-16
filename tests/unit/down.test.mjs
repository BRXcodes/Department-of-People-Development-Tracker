import { downByTruck, downText } from '../../src/eodLogic.js'
import assert from 'node:assert/strict'
const m = downByTruck([{ memberId: 'a', down: true, name: 'Brakes grinding' }, { memberId: 'a', down: true, resolved_at: '2026-12-01', name: 'old' }, { memberId: 'b', down: false, name: 'Tarp' }, { memberId: 'c', down: true, name: 'No start' }])
assert.deepEqual(Object.keys(m).sort(), ['a', 'c']); assert.equal(downText(m.a), 'Brakes grinding'); assert.equal(Object.keys(downByTruck(null)).length, 0)
console.log('down tests pass')
