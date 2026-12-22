import React, { useEffect, useState } from 'react'
import './InstallPrompt.css'
const KEY = 'install_prompt_dismissed'
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream
// Offers "Add to Home Screen". Android/Chrome uses the browser's install event; iPhone gets 2 lines of steps.
// Shows on phones only, never when already installed, and stays away for 30 days after "Not now".
export default function InstallPrompt() {
  const [evt, setEvt] = useState(null)
  const [show, setShow] = useState(false)
  useEffect(() => {
    let dismissed = 0
    try { dismissed = Number(localStorage.getItem(KEY)) || 0 } catch { /* ignore */ }
    if (isStandalone() || Date.now() - dismissed < 30 * 86400000) return
    const phone = window.matchMedia?.('(max-width: 900px)').matches
    if (!phone) return
    const onPrompt = e => { e.preventDefault(); setEvt(e); setShow(true) }
    const onInstalled = () => setShow(false)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    let t
    if (isIos()) t = setTimeout(() => setShow(true), 4000)
    return () => { clearTimeout(t); window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled) }
  }, [])
  if (!show) return null
  const dismiss = () => { try { localStorage.setItem(KEY, String(Date.now())) } catch { /* ignore */ } setShow(false) }
  const install = async () => { try { await evt.prompt(); await evt.userChoice } catch { /* ignore */ } dismiss() }
  return (
    <div className="install-card" role="dialog" aria-label="Install the app">
      <img src="/icons/icon-192.png" alt="" width="40" height="40" />
      <div className="install-text">
        <b>Add to Home Screen</b>
        <span>{evt ? 'Open it like an app, no browser bar.' : 'Tap Share, then "Add to Home Screen".'}</span>
      </div>
      {evt && <button type="button" className="btn btn-primary" onClick={install}>Install</button>}
      <button type="button" className="install-x" onClick={dismiss}>Not now</button>
    </div>
  )
}
