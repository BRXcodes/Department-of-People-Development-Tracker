// Pure helpers for browser push (no Supabase, no DOM) so they can be unit tested in Node.
export function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const arr = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i)
  return arr
}
// Row id for one device: first 32 hex chars of SHA-256(endpoint). Unique per device, safe to show nowhere.
export async function subscriptionId(endpoint, subtle = globalThis.crypto?.subtle) {
  const bytes = new TextEncoder().encode(String(endpoint))
  const hash = new Uint8Array(await subtle.digest('SHA-256', bytes))
  return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('').slice(0, 32)
}
const norm = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ')
// People for the "Who are you?" list. `people` = attendance members ({id,name}); `boards` = board members
// (fallback when people could not be loaded). One entry per person (by name), sorted by name.
// Each entry: { key, name, attId, memberId }.
export function reminderPeople(people = [], boards = []) {
  const seen = new Set()
  const out = []
  for (const p of people) {
    const k = norm(p.name)
    if (!k || seen.has(k)) continue
    seen.add(k); out.push({ key: `a:${p.id}`, name: p.name.trim(), attId: p.id, memberId: null })
  }
  if (!out.length) {
    for (const m of boards) {
      const k = norm(m.name)
      if (!k || seen.has(k)) continue
      seen.add(k); out.push({ key: `m:${m.id}`, name: m.name.trim(), attId: null, memberId: m.id })
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}
