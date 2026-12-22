import test from 'node:test'
import assert from 'node:assert/strict'
import { planWarnings, shareText, copyPlan, buildStanding, markCalledOut, unmarkCalledOut, calledSet, benchPerson, placePerson, makeMatcher } from '../../src/dayPlanLogic.js'

const P = (name, role = 'crew', extra = {}) => ({ key: name.toLowerCase(), name, shift: '8:00 Start time', role, senior: false, ...extra })
const people = [P('Amy Lee', 'lead'), P('Bob Ray'), P('Cal Dee'), P('Dan Fox', 'crew', { senior: true })]
const plan = (...crews) => ({ v: 2, routes: crews.map((crew, i) => ({ id: 'r' + i, zone: 'SLC', trucks: 1, crew })), called: [] })
const base = { people, duties: { byKey: {} }, hasSlc: true, dayName: 'Monday' }
const texts = ws => ws.map(w => w.text)

test('warning: team with no Lead or Senior', () => {
  const w = planWarnings(plan(['bob ray', 'cal dee']), base)
  assert.ok(texts(w).includes('SLC1 has no Lead or Senior'))
  assert.ok(!texts(planWarnings(plan(['bob ray', 'amy lee']), base)).some(t => /no Lead/.test(t)))
  assert.ok(!texts(planWarnings(plan(['bob ray', 'dan fox']), base)).some(t => /no Lead/.test(t)), 'senior counts')
})
test('no risk warnings when the SLC row is missing', () => {
  const w = planWarnings(plan(['bob ray']), { ...base, people: [], hasSlc: false, standing: { 'bob ray': { clipMax: 3, attPts: 12 } } })
  assert.deepEqual(w, [])
})
test('warning: clips 2 of 3 is amber, 3 is red, with the clip label', () => {
  const st = { 'bob ray': { clipMax: 2, clipType: 'seatbelt', attPts: 0 } }
  const w = planWarnings(plan(['amy lee', 'bob ray']), { ...base, standing: st })
  assert.ok(texts(w).includes('Bob has 2 of 3 seatbelt violation clips and is on SLC1'))
  const w3 = planWarnings(plan(['amy lee', 'bob ray']), { ...base, standing: { 'bob ray': { clipMax: 3, attPts: 0 } } })
  const bad = w3.find(x => x.text === 'Bob is at 3 clips')
  assert.equal(bad.level, 'bad')
  assert.equal(w3[0].level, 'bad', 'bad sorts first')
})
test('warning: Critical attendance only from 8 points, only for placed people', () => {
  const st = { 'bob ray': { clipMax: 0, attPts: 9 }, 'cal dee': { clipMax: 0, attPts: 7 }, 'dan fox': { clipMax: 0, attPts: 12 } }
  const w = planWarnings(plan(['amy lee', 'bob ray'], ['cal dee']), { ...base, standing: st })
  assert.ok(texts(w).includes('Bob is Critical on attendance (9 pts)'))
  assert.ok(!texts(w).some(t => /Cal|Dan/.test(t) && /Critical/.test(t)), '7 pts and bench: no warning')
})
test('called-out person on the bench is not warned; placed one is', () => {
  const p = markCalledOut(plan(['amy lee']), 'bob ray')
  assert.ok(!texts(planWarnings(p, base)).some(t => /Bob/.test(t)))
  const placed = markCalledOut(plan(['amy lee', 'bob ray']), 'bob ray')
  assert.ok(texts(planWarnings(placed, base)).includes('Bob called out but is on SLC1'))
})
test('old plans without called still work everywhere', () => {
  const old = { v: 2, routes: [{ id: 'a', zone: 'SLC', trucks: 1, crew: ['amy lee'] }] }
  assert.equal(calledSet(old).size, 0)
  assert.doesNotThrow(() => planWarnings(old, base))
  assert.doesNotThrow(() => shareText(old, { date: '2026-12-21', people, duties: null }))
  assert.deepEqual(unmarkCalledOut(old, 'x').called, [])
})
test('markCalledOut is idempotent; bench + mark keeps other data', () => {
  const p = markCalledOut(markCalledOut(plan(['amy lee', 'bob ray']), 'bob ray'), 'bob ray')
  assert.deepEqual(p.called, ['bob ray'])
  const b = benchPerson(p, 'bob ray')
  assert.deepEqual(b.routes[0].crew, ['amy lee']); assert.deepEqual(b.called, ['bob ray'])
  assert.deepEqual(placePerson(b, 'bob ray', 'r0').called, ['bob ray'], 'plan.called survives plan edits')
})
test('shareText lists who is out', () => {
  const t = shareText(markCalledOut(plan(['amy lee']), 'bob ray'), { date: '2026-12-21', people, duties: null })
  assert.match(t, /\nOut: Bob Ray/)
  assert.doesNotMatch(shareText(plan(['amy lee']), { date: '2026-12-21', people, duties: null }), /Out:/)
})
test('copyPlan: keeps zones and trucks, new ids, drops people not working, reports them', () => {
  const old = { v: 2, called: ['bob ray'], routes: [
    { id: 'old1', zone: 'SLC', trucks: 2, crew: ['amy lee', 'zed gone'] },
    { id: 'old2', zone: 'OG', trucks: 1, crew: ['bob ray', 'amy lee', 'someone else'] },
  ] }
  const { plan: np, dropped } = copyPlan(old, people)
  assert.equal(np.routes.length, 2)
  assert.deepEqual(np.routes.map(r => [r.zone, r.trucks]), [['SLC', 2], ['OG', 1]])
  assert.ok(np.routes.every((r, i) => r.id !== old.routes[i].id))
  assert.deepEqual(np.routes[0].crew, ['amy lee'])
  assert.deepEqual(np.routes[1].crew, ['bob ray'], 'a person appears once')
  assert.deepEqual(dropped, ['Zed Gone', 'Someone Else'])
  assert.deepEqual(np.called, [])
  assert.notEqual(np.routes[0].id, np.routes[1].id)
})
test('copyPlan: empty or missing source gives an empty plan', () => {
  assert.deepEqual(copyPlan({ v: 2, routes: [] }, people).plan.routes, [])
  assert.deepEqual(copyPlan(null, people), { plan: { v: 2, routes: [], called: [] }, dropped: [] })
})
test('buildStanding: matches attendance members to SLC keys, sums points and clips', () => {
  const match = makeMatcher(people)
  const { attByKey, standing } = buildStanding({
    attMembers: [{ id: 'a1', name: 'Bob Ray' }, { id: 'a2', name: 'Nobody Here' }],
    attIncidents: [{ employee_id: 'a1', type: 'ncns', points: 10, date: 'd' }, { employee_id: 'a2', type: 'late', points: 1 }],
    safetyMembers: [{ id: 's9', name: 'bob ray' }],
    safetyIncidents: [{ employee_id: 's9', type: 'seatbelt' }, { employee_id: 's9', type: 'seatbelt' }, { employee_id: 'x', type: 'backing' }],
    match,
  })
  assert.equal(attByKey['bob ray'].id, 'a1')
  assert.deepEqual(standing['bob ray'], { attId: 'a1', attPts: 10, clipMax: 2, clipType: 'seatbelt' })
  assert.equal(Object.keys(standing).length, 1, 'unmatched member skipped')
})
test('buildStanding: no data is fine (missing tables)', () => {
  const r = buildStanding({ match: () => null })
  assert.deepEqual(r, { attByKey: {}, standing: {} })
})
