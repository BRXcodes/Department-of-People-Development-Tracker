import React, { useEffect, useState } from 'react'
import { subscribeToasts } from '../toast'
import './Toast.css'
// Shows messages sent with toast() from src/toast.js. Mount once, in App.
export default function ToastHost() {
  const [items, setItems] = useState([])
  useEffect(() => subscribeToasts(t => {
    setItems(list => [...list.filter(x => x.message !== t.message), t].slice(-3))
    if (!t.sticky) setTimeout(() => setItems(list => list.filter(x => x.id !== t.id)), t.ms)
  }), [])
  if (!items.length) return null
  const close = id => setItems(list => list.filter(x => x.id !== id))
  return (
    <div className="toast-host" role="region" aria-label="Notifications">
      {items.map(t => (
        <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
          <span className="toast-msg">{t.message}</span>
          {t.action && <button type="button" className="toast-btn" onClick={() => { t.action.run(); close(t.id) }}>{t.action.label}</button>}
          <button type="button" className="toast-x" aria-label="Dismiss" onClick={() => close(t.id)}>✕</button>
        </div>
      ))}
    </div>
  )
}
