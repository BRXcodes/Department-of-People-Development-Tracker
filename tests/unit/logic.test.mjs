import * as L from '../../src/hqLogic.js'
import assert from 'node:assert/strict'
const day = off => { const d = L.todayStart(); d.setDate(d.getDate() + off); return L.toDayStr(d) }

// points: type table wins, falls back to stored points
assert.equal(L.attPoints([{type:'ncns'},{type:'late'},{type:'weird',points:3}]), 14)
assert.equal(L.attColor(5),'green'); assert.equal(L.attColor(6),'yellow'); assert.equal(L.attColor(8),'red')

// clips are per type
const c = L.clipCounts([{type:'seatbelt'},{type:'seatbelt'},{type:'backing'},{type:'nope'}])
assert.deepEqual(c,{seatbelt:2,distracted:0,backing:1})
assert.equal(L.clipMax([{type:'seatbelt'},{type:'distracted'},{type:'backing'}]),1) // 3 mixed != fired
assert.equal(L.clipColor(L.clipMax([{type:'seatbelt'},{type:'seatbelt'},{type:'seatbelt'}])),'red')

// dates
assert.equal(L.daysSince(day(-5)),5); assert.equal(L.daysSince(day(0)),0); assert.equal(L.daysUntil(day(3)),3)
assert.equal(L.daysSince(null),Infinity); assert.equal(L.daysSince('garbage'),Infinity)

// streaks
assert.equal(L.streakDays([]),Infinity)
assert.equal(L.streakDays([{date:day(-40)},{date:day(-10)}]),10)
assert.equal(L.nextMilestone(31),60); assert.equal(L.nextMilestone(Infinity),null)

// risk notes
assert.deepEqual(L.riskNotes(6,{seatbelt:0,distracted:0,backing:0}),['2 pts from Critical attendance'])
assert.deepEqual(L.riskNotes(7,{seatbelt:2,distracted:0,backing:0}).length,2)
assert.deepEqual(L.riskNotes(8,{seatbelt:0,distracted:0,backing:0}),[])

// patterns: find the Mondays inside the window
const mondays = []; for (let i=1;i<40 && mondays.length<3;i++){ const d=L.todayStart(); d.setDate(d.getDate()-i); if(d.getDay()===1) mondays.push({date:L.toDayStr(d)}) }
assert.ok(L.detectPatterns(mondays).some(f=>f.includes('Monday')))
assert.equal(L.detectPatterns([]).length,0)

// buckets
const mb = L.monthlyBuckets([{date:day(0)},{date:day(0)}],6)
assert.equal(mb.length,6); assert.equal(mb[5].count,2)
const wb = L.weekdayBuckets([{date:'2026-08-03'}]) // a Monday
assert.equal(wb[0].count,1); assert.equal(wb.reduce((s,b)=>s+b.count,0),1)

// matching
assert.equal(L.matchSafetyMember({id:'a',name:'Kale H'},[{id:'z',name:' kale h '}]).id,'z')
assert.equal(L.matchSafetyMember({id:'a',name:'X'},[{id:'z',name:'Y'}]),null)
assert.equal(L.initials('Marco Rivera'),'MR')
console.log('all logic tests passed')
