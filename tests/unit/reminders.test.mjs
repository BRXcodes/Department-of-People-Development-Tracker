import test from 'node:test'
import assert from 'node:assert/strict'
import { b64uEncode, b64uDecode, encryptPayload, vapidHeaders, p256Jwk, sendPush } from '../../supabase/functions/send-reminders/webpush.mjs'
import * as L from '../../supabase/functions/send-reminders/logic.mjs'
import { subscriptionId, reminderPeople, urlBase64ToUint8Array } from '../../src/pushLogic.js'

// RFC 8291 section 5 / appendix A
const RFC = {
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
  text: 'When I grow up, I want to be a watermelon',
}

test('encryptPayload reproduces the RFC 8291 example message byte for byte', async () => {
  const body = await encryptPayload({
    payload: RFC.text, p256dh: RFC.uaPublic, auth: RFC.auth,
    salt: b64uDecode(RFC.salt), senderJwk: p256Jwk(RFC.asPublic, RFC.asPrivate),
  })
  assert.equal(b64uEncode(body), RFC.body)
})

test('encryptPayload with random keys decrypts with the receiver key', async () => {
  const ecdh = { name: 'ECDH', namedCurve: 'P-256' }
  const ua = await crypto.subtle.generateKey(ecdh, true, ['deriveBits'])
  const uaPub = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey))
  const auth = crypto.getRandomValues(new Uint8Array(16))
  const msg = 'Today: Scenario 3.1 — Brandon'
  const body = await encryptPayload({ payload: msg, p256dh: b64uEncode(uaPub), auth: b64uEncode(auth) })
  const salt = body.slice(0, 16), idlen = body[20], asPub = body.slice(21, 21 + idlen), cipher = body.slice(21 + idlen)
  assert.equal(idlen, 65)
  const enc = new TextEncoder()
  const hk = async (s, ikm, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: s, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8))
  const cat = (...p) => Uint8Array.from(p.flatMap(x => [...x]))
  const asKey = await crypto.subtle.importKey('raw', asPub, ecdh, false, [])
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256))
  const ikm = await hk(auth, secret, cat(enc.encode('WebPush: info\0'), uaPub, asPub), 32)
  const cek = await hk(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hk(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12)
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), cipher))
  assert.equal(plain.at(-1), 2)
  assert.equal(new TextDecoder().decode(plain.slice(0, -1)), msg)
})

test('encryptPayload rejects oversized payloads and bad keys', async () => {
  await assert.rejects(encryptPayload({ payload: 'x'.repeat(4000), p256dh: RFC.uaPublic, auth: RFC.auth }), /too large/)
  await assert.rejects(encryptPayload({ payload: 'hi', p256dh: 'AAAA', auth: RFC.auth }), /bad subscription keys/)
})

test('VAPID header: ES256 JWT that verifies with the public key, aud = endpoint origin', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const h = await vapidHeaders({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', subject: 'mailto:a@b.co', publicKey: b64uEncode(pub), privateKey: jwk.d, nowSec: 1000 })
  const m = h.Authorization.match(/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/)
  assert.ok(m)
  assert.equal(m[4], b64uEncode(pub))
  assert.deepEqual(JSON.parse(new TextDecoder().decode(b64uDecode(m[1]))), { typ: 'JWT', alg: 'ES256' })
  assert.deepEqual(JSON.parse(new TextDecoder().decode(b64uDecode(m[2]))), { aud: 'https://fcm.googleapis.com', exp: 1000 + 43200, sub: 'mailto:a@b.co' })
  const sig = b64uDecode(m[3])
  assert.equal(sig.length, 64)
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, sig, new TextEncoder().encode(`${m[1]}.${m[2]}`)))
})

test('sendPush posts an encrypted body with VAPID headers and never follows redirects', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  const pub = b64uEncode(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)))
  let seen
  const r = await sendPush({
    subscription: { endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/x', keys: { p256dh: RFC.uaPublic, auth: RFC.auth } },
    payload: '{"title":"t"}', vapid: { subject: 'mailto:a@b.co', publicKey: pub, privateKey: jwk.d },
    fetchImpl: async (url, init) => { seen = { url, init }; return { status: 201 } },
  })
  assert.equal(r.status, 201)
  assert.equal(seen.init.headers['Content-Encoding'], 'aes128gcm')
  assert.match(seen.init.headers.Authorization, /^vapid t=/)
  assert.equal(seen.init.redirect, 'error')
  assert.ok(seen.init.body.length > 86 + 16)
})

test('Denver time: DST and UTC offsets', () => {
  assert.deepEqual(L.denverNow(new Date('2026-12-21T13:00:00Z')), { day: '2026-12-21', hour: 6, minute: 0, hhmm: '06:00' }) // MST, UTC-7
  assert.equal(L.denverNow(new Date('2026-07-01T12:00:00Z')).hhmm, '06:00') // MDT, UTC-6
  assert.equal(L.denverNow(new Date('2026-12-21T06:30:00Z')).day, '2026-12-20') // still the evening before in Denver
  assert.equal(L.denverNow(new Date('2026-12-21T07:00:00Z')).hhmm, '00:00') // midnight is 00, not 24
})
test('activeSlot: 5 minute window from each slot, server clock (UTC) is irrelevant', () => {
  const at = iso => L.activeSlot(L.denverNow(new Date(iso)))
  assert.equal(at('2026-12-21T13:00:00Z'), '06:00')
  assert.equal(at('2026-12-21T13:04:59Z'), '06:00')
  assert.equal(at('2026-12-21T13:05:00Z'), null)
  assert.equal(at('2026-12-21T12:59:00Z'), null)
  assert.equal(at('2026-12-21T19:02:00Z'), '12:00')
  assert.equal(at('2026-12-22T01:00:00Z'), '18:00')
  assert.equal(at('2026-12-21T06:00:00Z'), null) // 06:00 UTC is 11 PM in Denver, not a slot
  assert.equal(at('2026-12-21T00:00:00Z'), null)
})
test('endpoint allow-list', () => {
  const ok = ['https://fcm.googleapis.com/fcm/send/abc', 'https://web.push.apple.com/Qx', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-par02p.notify.windows.com/w/?token=1']
  const bad = ['http://169.254.169.254/', 'https://169.254.169.254/', 'http://fcm.googleapis.com/x', 'https://evil.com/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.com/x',
    'https://storage.googleapis.com/b', 'https://user:pw@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'ftp://push.apple.com/x', 'not a url', '', null, undefined, 'https://notpush.apple.com/x']
  for (const u of ok) assert.equal(L.isAllowedPushEndpoint(u), true, u)
  for (const u of bad) assert.equal(L.isAllowedPushEndpoint(u), false, String(u))
})
test('caller secret: fails closed', () => {
  assert.equal(L.secretMatches('abc', 'abc'), true)
  assert.equal(L.secretMatches('abd', 'abc'), false)
  assert.equal(L.secretMatches('abcd', 'abc'), false)
  assert.equal(L.secretMatches('', ''), false)
  assert.equal(L.secretMatches('x', ''), false)
  assert.equal(L.secretMatches(undefined, 'abc'), false)
  assert.equal(L.secretMatches(null, undefined), false)
})
test('planReminders: by person across boards, only own tasks, skips done', () => {
  const att = [{ id: 'A1', name: 'Brandon Lee' }, { id: 'A2', name: 'Sam Ortiz' }, { id: 'A3', name: 'Sam Young' }]
  const board = [{ id: 'm1', name: 'Brandon' }, { id: 'm2', name: 'Brandon Lee' }, { id: 'm3', name: 'Sam' }, { id: 'm4', name: 'Sam Ortiz' }]
  const tasks = [
    { id: 't1', name: 'Scenario 3.1 — Tohi', description: 'Below $494\nsecond line', member_id: 'm1' }, // PD board, first name only
    { id: 't2', name: 'Wash truck', description: '', member_id: 'm2' },       // other board, full name
    { id: 't3', name: 'Sam thing', description: '', member_id: 'm3' },        // ambiguous first name: nobody
    { id: 't4', name: 'Done thing', description: '', member_id: 'm4' },
  ]
  const subs = [
    { id: 's1', att_id: 'A1', member_id: 'A1' }, { id: 's2', att_id: 'A1', member_id: 'A1' }, // two devices
    { id: 's3', att_id: null, member_id: 'm2' },                                              // old row: board member only
    { id: 's4', att_id: 'A2', member_id: 'A2' }, { id: 's5', att_id: 'A3', member_id: 'A3' },
  ]
  const r = L.planReminders({ tasks, done: new Set(['t4']), boardMembers: board, attMembers: att, subs })
  const byId = Object.fromEntries(r.sends.map(x => [x.sub.id, x.payload]))
  assert.deepEqual(Object.keys(byId).sort(), ['s1', 's2', 's3'])
  assert.equal(byId.s1.title, 'You have 2 tasks today')
  assert.match(byId.s1.body, /Scenario 3.1/)
  assert.equal(byId.s3.title, 'You have 2 tasks today') // linked to Brandon Lee through the name
  assert.equal(r.unmatched, 2)
})
test('reminderPayload: single task uses its first note line', () => {
  const p = L.reminderPayload([{ name: 'Scenario 3.1 — Brandon', description: '\nBelow $494 2 months\nx' }])
  assert.equal(p.title, 'Today: Scenario 3.1 — Brandon'); assert.equal(p.body, 'Below $494 2 months'); assert.equal(p.url, '/')
  assert.ok(L.reminderPayload([{ name: 'x'.repeat(300), description: '' }]).title.length <= 80)
})

test('pushLogic: subscription id is a stable per-endpoint hash; key decode', async () => {
  const a = await subscriptionId('https://fcm.googleapis.com/fcm/send/AAAA1111111111111111')
  const b = await subscriptionId('https://fcm.googleapis.com/fcm/send/BBBB1111111111111111')
  assert.match(a, /^[0-9a-f]{32}$/); assert.notEqual(a, b)
  assert.equal(a, await subscriptionId('https://fcm.googleapis.com/fcm/send/AAAA1111111111111111'))
  assert.equal(urlBase64ToUint8Array(RFC.uaPublic).length, 65)
})
test('reminderPeople: one per person, falls back to board members', () => {
  const list = reminderPeople([{ id: 'a', name: 'Zed Zee' }, { id: 'b', name: 'Amy Ames' }, { id: 'c', name: 'amy ames' }], [{ id: 'm', name: 'Q' }])
  assert.deepEqual(list.map(x => x.name), ['Amy Ames', 'Zed Zee'])
  const fb = reminderPeople([], [{ id: 'm1', name: 'Sam' }, { id: 'm2', name: 'sam' }])
  assert.equal(fb.length, 1); assert.equal(fb[0].memberId, 'm1'); assert.equal(fb[0].attId, null)
})
