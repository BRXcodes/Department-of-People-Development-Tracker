// The Daily must be identical on every device. Chrome/Android (V8) sorts with TimSort, every iPhone browser
// (JavaScriptCore) with a merge sort, so a comparator that calls rand() produced a different day on each.
import test from 'node:test'
import assert from 'node:assert/strict'
import { daily, practice, lesson, SCENARIO_VERSION } from '../../src/gauntlet/index.js'
function mergeSort(arr, cmp) { // top-down merge sort: visits pairs in a different order than TimSort
  if (arr.length <= 1) return arr
  const mid = arr.length >> 1
  const a = mergeSort(arr.slice(0, mid), cmp), b = mergeSort(arr.slice(mid), cmp)
  const out = []
  let i = 0, j = 0
  while (i < a.length && j < b.length) out.push(cmp(b[j], a[i]) < 0 ? b[j++] : a[i++])
  while (i < a.length) out.push(a[i++])
  while (j < b.length) out.push(b[j++])
  return out
}
function withSort(sortImpl, fn) {
  const native = Array.prototype.sort
  Array.prototype.sort = function (cmp) {
    const out = sortImpl(Array.from(this), cmp || ((x, y) => (String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0)))
    for (let k = 0; k < out.length; k++) this[k] = out[k]
    return this
  }
  try { return fn() } finally { Array.prototype.sort = native }
}
test('SCENARIO_VERSION is 3 so cached days from the old engine are ignored', () => {
  assert.equal(SCENARIO_VERSION, 3)
  assert.equal(daily('2026-12-01').scenario.v, 3)
})
test('the Daily (scenario, best plan, best cost, curveball) does not depend on the sort algorithm', () => {
  const dates = ['2026-12-01', '2026-12-03', '2026-12-12', '2026-12-15', '2027-01-09', '2027-02-02']
  const native = dates.map(d => JSON.stringify(daily(d)))
  const merged = withSort(mergeSort, () => dates.map(d => JSON.stringify(daily(d))))
  dates.forEach((d, i) => assert.equal(merged[i], native[i], `daily ${d} differs under a merge sort`))
})
test('practice days and lessons do not depend on the sort algorithm either', () => {
  const native = [practice('abc'), practice(7), lesson(2, 3), lesson(3, 3), lesson(4, 3)].map(x => JSON.stringify(x))
  const merged = withSort(mergeSort, () => [practice('abc'), practice(7), lesson(2, 3), lesson(3, 3), lesson(4, 3)].map(x => JSON.stringify(x)))
  assert.deepEqual(merged, native)
})
test('the Daily survives a JSON round trip (the hub caches it in localStorage) with the same costs', async () => {
  const { evaluate } = await import('../../src/gauntlet/index.js')
  const d = daily('2026-12-16')
  const back = JSON.parse(JSON.stringify(d))
  assert.equal(evaluate(back.scenario, back.best.plan).cost, d.best.cost)
})
