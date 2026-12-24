// Web Push for the reminder function: VAPID signing (RFC 8292) and aes128gcm payload encryption (RFC 8291).
// Plain WebCrypto, no dependencies, so it runs in Deno (Supabase Edge) and in Node (unit tests).
const enc = new TextEncoder()
export function b64uEncode(bytes) {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function b64uDecode(str) {
  const b64 = String(str).replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (String(str).length % 4)) % 4)
  const raw = atob(b64)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}
// P-256 private key from the VAPID pair: privateB64u = 32-byte d, publicB64u = 65-byte uncompressed point.
export function p256Jwk(publicB64u, privateB64u) {
  const pub = b64uDecode(publicB64u)
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('VAPID public key must be a 65-byte uncompressed P-256 point')
  const jwk = { kty: 'EC', crv: 'P-256', x: b64uEncode(pub.slice(1, 33)), y: b64uEncode(pub.slice(33, 65)) }
  if (privateB64u) jwk.d = privateB64u
  return jwk
}
// "Authorization" header for one push endpoint. aud is the endpoint's origin; the token lives 12 hours.
export async function vapidHeaders({ endpoint, subject, publicKey, privateKey, nowSec = Math.floor(Date.now() / 1000), ttlSec = 12 * 3600 }) {
  const aud = new URL(endpoint).origin
  const header = b64uEncode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const body = b64uEncode(enc.encode(JSON.stringify({ aud, exp: nowSec + ttlSec, sub: subject })))
  const key = await crypto.subtle.importKey('jwk', p256Jwk(publicKey, privateKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  // WebCrypto returns the raw r||s form that JWT ES256 needs.
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${body}`)))
  return { Authorization: `vapid t=${header}.${body}.${b64uEncode(sig)}, k=${publicKey}` }
}
async function hkdf(salt, ikm, info, bytes) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8))
}
export const MAX_PAYLOAD_BYTES = 3900 // 4096-byte record minus header (86) and tag (16), with room to spare
// Encrypt a payload for one subscription (keys.p256dh, keys.auth). Returns the request body (header + ciphertext).
// salt / senderJwk are only passed by tests; in production both are random per message.
export async function encryptPayload({ payload, p256dh, auth, salt, senderJwk }) {
  const data = typeof payload === 'string' ? enc.encode(payload) : payload
  if (data.length > MAX_PAYLOAD_BYTES) throw new Error('payload too large')
  const uaPublic = b64uDecode(p256dh)
  const authSecret = b64uDecode(auth)
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error('bad subscription keys')
  const ecdh = { name: 'ECDH', namedCurve: 'P-256' }
  let asPriv, asPubRaw
  if (senderJwk) {
    asPriv = await crypto.subtle.importKey('jwk', senderJwk, ecdh, false, ['deriveBits'])
    asPubRaw = concat(Uint8Array.of(4), b64uDecode(senderJwk.x), b64uDecode(senderJwk.y))
  } else {
    const pair = await crypto.subtle.generateKey(ecdh, true, ['deriveBits'])
    asPriv = pair.privateKey
    asPubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  }
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, ecdh, false, [])
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asPriv, 256))
  const theSalt = salt || crypto.getRandomValues(new Uint8Array(16))
  const ikm = await hkdf(authSecret, secret, concat(enc.encode('WebPush: info\0'), uaPublic, asPubRaw), 32)
  const cek = await hkdf(theSalt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(theSalt, ikm, enc.encode('Content-Encoding: nonce\0'), 12)
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(data, Uint8Array.of(2))))
  const rs = Uint8Array.of(0, 0, 0x10, 0) // record size 4096, big endian
  return concat(theSalt, rs, Uint8Array.of(asPubRaw.length), asPubRaw, cipher)
}
// Send one message. Returns { status } (push services answer 201 on success, 404/410 when the device is gone).
export async function sendPush({ subscription, payload, vapid, ttl = 3600, urgency = 'normal', fetchImpl = fetch }) {
  const { endpoint, keys } = subscription
  const body = await encryptPayload({ payload, p256dh: keys.p256dh, auth: keys.auth })
  const headers = await vapidHeaders({ endpoint, ...vapid })
  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { ...headers, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(ttl), Urgency: urgency },
    body,
    redirect: 'error', // never follow a redirect to somewhere else
    signal: AbortSignal.timeout(10000), // one hung push service cannot stall the whole run
  })
  return { status: res.status }
}
