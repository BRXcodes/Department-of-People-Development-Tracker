import test from 'node:test'
import assert from 'node:assert/strict'
import * as S from '../../src/sodLogic.js'

const rows = [
  { id: 's1', truck_id: 't1', truck_name: 'Truck 1', day: '2026-12-31', checked_out_by: 'Luis', took_tools: true, tools: 'Sawzall, Dolly', tool_photo: 'p', tool_returned_photo: null, submitted_at: '2026-12-31T07:00:00Z' },
  { id: 's2', truck_id: 't2', truck_name: 'Truck 2', day: '2026-12-31', checked_out_by: 'Ana', took_tools: false, tools: null, tool_photo: null, tool_returned_photo: null, submitted_at: '2026-12-31T07:30:00Z' },
  { id: 's3', truck_id: 't3', truck_name: 'Truck 3', day: '2026-12-31', checked_out_by: 'Dana', took_tools: true, tools: 'Straps', tool_photo: 'p', tool_returned_photo: 'ret', returned_at: '2026-12-31T18:00:00Z', submitted_at: '2026-12-31T06:45:00Z' },
]

test('sodFor finds the truck/day row', () => {
  assert.equal(S.sodFor(rows, 't1', '2026-12-31').checked_out_by, 'Luis')
  assert.equal(S.sodFor(rows, 't1', '2026-12-30'), null)
})

test('missingForSod requires name, motive, and tool fields only when taking tools', () => {
  assert.deepEqual(S.missingForSod({ truckId: null }), ['truck', 'your name', 'Motive screenshot'])
  assert.deepEqual(S.missingForSod({ truckId: 't1', name: 'Luis', motiveDone: true, tookTools: false }), [])
  assert.deepEqual(S.missingForSod({ truckId: 't1', name: 'Luis', motiveDone: true, tookTools: true }), ['which tools', 'tool photo'])
  assert.deepEqual(S.missingForSod({ truckId: 't1', name: 'Luis', motiveDone: true, tookTools: true, tools: 'Dolly', toolPhotoDone: true }), [])
})

test('buildSod nulls tool fields when no tools taken', () => {
  const noTools = S.buildSod({ id: 'x', truckId: 't1', truckName: 'Truck 1', day: '2026-12-31', name: 'Luis ', motivePhoto: 'm', tookTools: false, tools: 'ignored', toolPhoto: 'ignored' })
  assert.equal(noTools.took_tools, false); assert.equal(noTools.tools, null); assert.equal(noTools.tool_photo, null)
  assert.equal(noTools.checked_out_by, 'Luis')
  const withTools = S.buildSod({ id: 'y', truckId: 't1', truckName: 'Truck 1', day: '2026-12-31', name: 'Luis', motivePhoto: 'm', tookTools: true, tools: ' Sawzall ', toolPhoto: 'tp' })
  assert.equal(withTools.tools, 'Sawzall'); assert.equal(withTools.tool_photo, 'tp'); assert.equal(withTools.tool_returned_photo, null)
})

test('buildSod carries optional clipboard/phone, trimmed, null when blank', () => {
  const a = S.buildSod({ id: 'z', truckId: 't1', truckName: 'Truck 1', day: '2026-12-31', name: 'Luis', motivePhoto: 'm', tookTools: false, clipboard: ' SLC1 ', phone: 'UC1' })
  assert.equal(a.clipboard, 'SLC1'); assert.equal(a.phone, 'UC1')
  const b = S.buildSod({ id: 'z2', truckId: 't1', truckName: 'Truck 1', day: '2026-12-31', name: 'Luis', motivePhoto: 'm', tookTools: false, clipboard: '  ', phone: '' })
  assert.equal(b.clipboard, null); assert.equal(b.phone, null)
})

test('toolReturnDue only for trucks that took tools and have not returned', () => {
  assert.equal(S.toolReturnDue(rows, 't1', '2026-12-31').id, 's1') // took tools, not returned
  assert.equal(S.toolReturnDue(rows, 't2', '2026-12-31'), null)    // no tools
  assert.equal(S.toolReturnDue(rows, 't3', '2026-12-31'), null)    // already returned
  assert.equal(S.toolReturnDue(rows, 't1', '2026-12-30'), null)    // wrong day
})

test('toolsOut lists outstanding tools for the day', () => {
  const out = S.toolsOut(rows, '2026-12-31')
  assert.equal(out.length, 1)
  assert.deepEqual(out[0], { truck_name: 'Truck 1', tools: 'Sawzall, Dolly', by: 'Luis' })
})

test('sodForDay newest first', () => {
  assert.deepEqual(S.sodForDay(rows, '2026-12-31').map(r => r.id), ['s2', 's1', 's3'])
})

test('returnSlotLabel', () => {
  assert.equal(S.returnSlotLabel('Sawzall, Dolly'), 'Return: Sawzall, Dolly')
})
