import { supabase } from './supabase'
import { urlBase64ToUint8Array, subscriptionId } from './pushLogic'
const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY
// The RPC itself is absent (push_subscriptions.sql v2 not run): PostgREST PGRST202 / Postgres 42883.
const functionMissing = e => e?.code === 'PGRST202' || e?.code === '42883' || /could not find the function|function .* does not exist/i.test(e?.message || '')
export const LEGACY_NOTE = 'Reminders are on, but the server setup is old (run supabase/push_subscriptions.sql again). Switching phones or people may fail until then.'
const missing = e => /does not exist|could not find the table|schema cache|column/i.test(e?.message || '')
export function isPushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}
// Who is on the other end of this device. Reminders go to a person (Attendance id), not to one board's member row.
// People for the list: attendance members, with the removed ones left out when the column exists.
export async function loadReminderPeople() {
  let r = await supabase.from('attendance_members').select('id, name').is('removed_at', null)
  if (r.error) r = await supabase.from('attendance_members').select('id, name')
  return r.error ? [] : r.data || []
}
async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration()
  return reg ? reg.pushManager.getSubscription() : null
}
// Is this device really subscribed (not just remembered in localStorage)?
export async function hasLiveSubscription() {
  if (!isPushSupported()) return false
  try { return !!(await currentSubscription()) } catch { return false }
}
export async function registerPush(memberId, attId = null) {
  if (!isPushSupported()) return { ok: false, reason: 'not-supported' }
  if (!memberId && !attId) return { ok: false, reason: 'error' }
  try {
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') return { ok: false, reason: 'denied' }
    if (!VAPID_PUBLIC_KEY) {
      console.error('VITE_VAPID_PUBLIC_KEY not set')
      return { ok: false, reason: 'config-error' }
    }
    const registration = await navigator.serviceWorker.register('/sw.js')
    await navigator.serviceWorker.ready
    let subscription = await registration.pushManager.getSubscription()
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      })
    }
    const subJson = subscription.toJSON()
    const id = await subscriptionId(subJson.endpoint)
    const regRow = { p_id: id, p_member_id: memberId || attId, p_att_id: attId, p_sub: subJson }
    const viaFn = await supabase.rpc('push_register', regRow)
    if (!viaFn.error) return { ok: true }
    if (!functionMissing(viaFn.error)) {
      console.error('Failed to save push subscription:', viaFn.error)
      return { ok: false, reason: missing(viaFn.error) ? 'needs-setup' : 'save-failed' }
    }
    // push_subscriptions.sql (v2) is not run yet: use the old direct delete + insert, and tell the caller so it can show a note.
    const del = await supabase.from('push_subscriptions').delete().eq('id', id)
    if (del.error && missing(del.error)) return { ok: false, reason: 'needs-setup' }
    const row = { id, member_id: memberId || attId, att_id: attId, subscription: subJson }
    let { error } = await supabase.from('push_subscriptions').insert(row)
    if (error && /att_id/i.test(error.message || '')) { // older table shape still works
      const { att_id, ...old } = row
      ;({ error } = await supabase.from('push_subscriptions').insert(old))
    }
    if (error) {
      console.error('Failed to save push subscription:', error)
      return { ok: false, reason: missing(error) ? 'needs-setup' : 'save-failed' }
    }
    return { ok: true, note: LEGACY_NOTE }
  } catch (err) {
    console.error('Push registration error:', err)
    return { ok: false, reason: 'error' }
  }
}
// Stop reminders on this device: remove the server row, unsubscribe the browser, forget the person.
export async function unregisterPush() {
  let serverCleaned = true
  try {
    const sub = await currentSubscription()
    if (sub) {
      const id = await subscriptionId(sub.endpoint)
      let { error } = await supabase.rpc('push_unregister', { p_id: id })
      if (error && functionMissing(error)) ({ error } = await supabase.from('push_subscriptions').delete().eq('id', id))  // legacy path
      if (error) serverCleaned = false
      await sub.unsubscribe()
    }
  } catch (err) {
    console.error('Push unregister error:', err)
    serverCleaned = false
  }
  clearSubscribedPerson()
  // If the row could not be deleted the push service answers 404/410 once the browser subscription is gone,
  // and the reminder function then deletes the row itself.
  return { ok: true, serverCleaned }
}
// A notification straight from this device: checks permission and the service worker, not the server.
export async function showLocalTest() {
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    if (!reg || Notification.permission !== 'granted') return false
    await reg.showNotification('Test reminder', { body: 'This device can show reminders.', icon: '/favicon.svg', data: { url: '/' } })
    return true
  } catch { return false }
}
export function getSubscribedMemberId() {
  return localStorage.getItem('push_member_id')
}
export function setSubscribedMemberId(id) {
  localStorage.setItem('push_member_id', id)
}
export function getSubscribedPerson() {
  return { key: localStorage.getItem('push_person_key'), name: localStorage.getItem('push_person_name') }
}
export function setSubscribedPerson(person) {
  localStorage.setItem('push_person_key', person.key)
  localStorage.setItem('push_person_name', person.name)
  localStorage.setItem('push_member_id', person.attId || person.memberId || '')
}
export function clearSubscribedPerson() {
  for (const k of ['push_member_id', 'push_person_key', 'push_person_name']) localStorage.removeItem(k)
}
