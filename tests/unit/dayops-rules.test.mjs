import test from 'node:test'
import assert from 'node:assert/strict'
import * as R from '../../src/dayOpsRules.js'
import * as HQ from '../../src/hqLogic.js'

test('point values and thresholds are the policy', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(R.ATT_TYPES).map(([k, v]) => [k, v.points])), { ncns: 10, same_day: 4, late_30: 2, late: 1 })
  assert.equal(R.ATT_YELLOW, 6); assert.equal(R.ATT_RED, 8); assert.equal(R.CLIP_LIMIT, 3)
})
test('rules match hqLogic today (drift guard)', () => {
  assert.deepEqual(R.ATT_TYPES, HQ.ATT_TYPES)
  assert.deepEqual(R.CLIP_TYPES, HQ.CLIP_TYPES)
  assert.equal(R.ATT_YELLOW, HQ.ATT_YELLOW); assert.equal(R.ATT_RED, HQ.ATT_RED); assert.equal(R.CLIP_LIMIT, HQ.CLIP_LIMIT)
  const incs = [{ type: 'ncns', points: 10 }, { type: 'late' }, { type: 'bogus' }]
  assert.equal(R.attPoints(incs), HQ.attPoints(incs))
  for (const n of [0, 5, 6, 7, 8, 12]) assert.equal(R.attColor(n), HQ.attColor(n))
  const clips = [{ type: 'seatbelt' }, { type: 'seatbelt' }, { type: 'backing' }]
  assert.deepEqual(R.clipCounts(clips), HQ.clipCounts(clips))
  assert.equal(R.clipMax(clips), HQ.clipMax(clips))
})
test('attPoints: stored points first, table as fallback, empty is 0', () => {
  assert.equal(R.attPoints([{ type: 'late', points: 3 }, { type: 'same_day' }]), 7)
  assert.equal(R.attPoints([]), 0); assert.equal(R.attPoints(undefined), 0)
})
test('status labels keep the wording on screen', () => {
  assert.deepEqual([5, 6, 7, 8].map(R.attStatusLabel), ['Good Standing', 'Warning', 'Warning', 'Critical'])
  assert.deepEqual([0, 1, 2, 3, 4].map(R.clipStatusLabel), ['Good Standing', 'Good Standing', 'Final Warning', 'Termination', 'Termination'])
})
test('worstClipType', () => {
  assert.equal(R.worstClipType([]), null)
  assert.equal(R.worstClipType([{ type: 'backing' }, { type: 'seatbelt' }, { type: 'seatbelt' }]), 'seatbelt')
})
test('findDuplicate ignores case, spacing, empty', () => {
  const list = [{ id: 1, name: 'Mike  Smith' }]
  assert.equal(R.findDuplicate(' mike smith ', list).id, 1)
  assert.equal(R.findDuplicate('Mike Smythe', list), null)
  assert.equal(R.findDuplicate('   ', list), null)
  assert.equal(R.findDuplicate('x', undefined), null)
})
test('matchSafetyMember: id first, then name', () => {
  const sm = [{ id: 'a', name: 'Zed' }, { id: 'b', name: 'Amy Lee' }]
  assert.equal(R.matchSafetyMember({ id: 'a', name: 'Other' }, sm).id, 'a')
  assert.equal(R.matchSafetyMember({ id: 'q', name: ' amy  lee' }, sm).id, 'b')
  assert.equal(R.matchSafetyMember({ id: 'q', name: 'Nobody' }, sm), null)
})
test('SENIORS is one exported list and the planner re-exports it', async () => {
  const L = await import('../../src/dayPlanLogic.js')
  assert.equal(L.SENIORS, R.SENIORS)
  assert.equal(R.SENIORS.length, 5)
})
