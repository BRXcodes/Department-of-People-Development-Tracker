import React, { useEffect, useMemo, useState } from 'react'
import { isPushSupported, registerPush, unregisterPush, hasLiveSubscription, showLocalTest, loadReminderPeople, getSubscribedPerson, setSubscribedPerson, clearSubscribedPerson } from '../pushUtils'
import { reminderPeople } from '../pushLogic'
import './Modal.css'

export default function NotifyModal({ members = [], people: peopleProp, onClose }) {
  const [loaded, setLoaded] = useState(peopleProp || null)
  const saved = getSubscribedPerson()
  const [personKey, setPersonKey] = useState(saved.key || '')
  const [status, setStatus] = useState(saved.key ? 'checking' : 'idle')
  const [error, setError] = useState(null)
  const [info, setInfo] = useState(null)
  const options = useMemo(() => reminderPeople(loaded || [], members), [loaded, members])
  useEffect(() => {
    if (peopleProp) return
    let dead = false
    loadReminderPeople().then(p => { if (!dead) setLoaded(p) })
    return () => { dead = true }
  }, [peopleProp])
  // localStorage alone is not proof: the browser subscription must still exist on this device.
  useEffect(() => {
    if (!saved.key) return
    let dead = false
    hasLiveSubscription().then(live => {
      if (dead) return
      if (live) setStatus('subscribed')
      else { clearSubscribedPerson(); setPersonKey(''); setStatus('idle') }
    })
    return () => { dead = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const chosen = options.find(o => o.key === personKey)
  async function handleEnable() {
    if (!chosen) return
    setStatus('loading'); setError(null); setInfo(null)
    const result = await registerPush(chosen.memberId, chosen.attId)
    if (result.ok) {
      setSubscribedPerson(chosen)
      setStatus('subscribed')
      if (result.note) setInfo(result.note)
    } else {
      setStatus('idle')
      if (result.reason === 'denied') setError('Notification permission was denied. Please allow in your browser settings.')
      else if (result.reason === 'not-supported') setError('Push notifications are not supported on this browser.')
      else if (result.reason === 'config-error') setError('Push notification configuration error. Contact your manager.')
      else if (result.reason === 'needs-setup') setError('Reminders are not set up on the server yet (supabase/push_subscriptions.sql). Tell your manager.')
      else setError('Something went wrong. Please try again.')
    }
  }
  async function handleDisable() {
    setStatus('loading'); setError(null)
    const r = await unregisterPush()
    setPersonKey('')
    setStatus('idle')
    if (!r.serverCleaned) setInfo('Turned off on this phone. The server copy will clear itself the next time it tries to send.')
  }
  async function handleTest() {
    setInfo((await showLocalTest()) ? 'Sent a test to this device.' : 'Could not show a test. Check notification permission for this app.')
  }
  if (!isPushSupported()) {
    return (
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal" style={{ maxWidth: 380 }} onClick={e => e.stopPropagation()}>
          <div className="modal-header">
            <h2>Notifications</h2>
            <button className="modal-close" onClick={onClose}>✕</button>
          </div>
          <div className="modal-body">
            <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.6 }}>
              Push notifications aren't supported on this browser. Try using Chrome or Edge, or add this app to your home screen on iOS.
            </p>
          </div>
          <div className="modal-footer">
            <button className="btn-cancel" onClick={onClose}>Close</button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 380 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Task Reminders</h2>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          {status === 'checking' ? (
            <p style={{ fontSize: 14, color: 'var(--gray-600)' }}>Checking this device...</p>
          ) : status === 'subscribed' ? (
            <>
              <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.6 }}>
                ✓ Reminders are enabled for <strong>{saved.name || chosen?.name || 'you'}</strong> on this device.
              </p>
              <p style={{ fontSize: 13, color: 'var(--gray-500)', lineHeight: 1.5, margin: '0 0 10px' }}>
                You get a push at 6 AM, noon or 6 PM (Salt Lake time) for your own tasks that have that reminder. Scenarios and morning meetings you run come at 6 AM.
              </p>
              <button className="btn-cancel" style={{ width: '100%', marginTop: 4, minHeight: 44 }} onClick={handleTest}>
                Show a test on this phone
              </button>
              <button className="btn-cancel" style={{ width: '100%', marginTop: 8, minHeight: 44 }} onClick={handleDisable}>
                Disable Reminders
              </button>
              {info && <p className="pd-note" role="status" style={{ fontSize: 13, marginTop: 8 }}>{info}</p>}
            </>
          ) : (
            <>
              <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.6 }}>
                Get push notifications when your tasks are due. Pick your name and tap enable.
              </p>
              <label className="field-label">Who are you?</label>
              <select className="field-input" value={personKey} onChange={e => setPersonKey(e.target.value)}>
                <option value="">Pick your name</option>
                {options.map(o => (
                  <option key={o.key} value={o.key}>{o.name}</option>
                ))}
              </select>
              {error && <p className="error-msg">{error}</p>}
              {info && <p style={{ fontSize: 13, marginTop: 8 }}>{info}</p>}
            </>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn-cancel" onClick={onClose}>Close</button>
          {status !== 'subscribed' && status !== 'checking' && (
            <button className="btn-confirm" onClick={handleEnable} disabled={status === 'loading' || !chosen}>
              {status === 'loading' ? 'Enabling...' : 'Enable Reminders'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
