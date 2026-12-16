import * as L from '../../src/hqLogic.js'
import assert from 'node:assert/strict'
const att = [{id:'a1',name:'Bennett Cole'},{id:'a2',name:'Owen Fisher'},{id:'a3',name:'Owen Mason'},{id:'a4',name:'Skye Sosa'}]
const r = L.linkTaskMembers([{id:'m1',name:'Bennett'},{id:'m2',name:'Owen'},{id:'m3',name:'Skye Sosa'},{id:'m4',name:'Mike'},{id:'m5',name:' bennett '}], att)
assert.equal(r.byMember.m1,'a1'); assert.equal(r.byMember.m3,'a4'); assert.equal(r.byMember.m5,'a1')
assert.equal(r.unlinked.find(u=>u.member.id==='m2').reason,'ambiguous')
assert.equal(r.unlinked.find(u=>u.member.id==='m4').reason,'no match')
const today = L.toDayStr(L.todayStart())
const s = L.taskStats([{days:[today,'issue'],completions:{[today]:'done'}},{days:[today],completions:{}}])
assert.equal(s.weekTotal,2); assert.equal(s.weekDone,1); assert.equal(s.dueToday.length,2); assert.equal(s.missed30,0)
const wb = L.weekBounds(new Date(2026,11,15)) // Tue Dec 15 2026
assert.deepEqual(wb,{start:'2026-12-14',end:'2026-12-20'})
assert.deepEqual(L.weekBounds(new Date(2026,11,20)),{start:'2026-12-14',end:'2026-12-20'}) // Sunday
console.log('link + task tests passed')
