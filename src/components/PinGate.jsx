import React, { useCallback, useEffect, useState } from 'react'
import { GATE_CODE, GATE_KEY, isUnlocked, unlockUntil, checkEntry } from '../gateLogic'
import './PinGate.css'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del']
const LETTERS = { 2: 'ABC', 3: 'DEF', 4: 'GHI', 5: 'JKL', 6: 'MNO', 7: 'PQRS', 8: 'TUV', 9: 'WXYZ' }

function readUnlocked() {
  try { return isUnlocked(localStorage.getItem(GATE_KEY)) } catch { return false }
}

// Phone-style keypad shown before the app. Once the right code is entered, this device stays
// unlocked for 30 days (saved in the browser), then asks again.
export default function PinGate({ children }) {
  const [open, setOpen] = useState(readUnlocked)
  const [entry, setEntry] = useState('')
  const [wrong, setWrong] = useState(false)

  const press = useCallback(k => {
    if (wrong || entry.length >= GATE_CODE.length) return
    if (k === 'del') { setEntry(entry.slice(0, -1)); return }
    const next = entry + k
    setEntry(next)
    const r = checkEntry(next)
    if (r === 'ok') {
      try { localStorage.setItem(GATE_KEY, String(unlockUntil())) } catch { /* private mode: unlocked for this visit only */ }
      setTimeout(() => setOpen(true), 150)
    } else if (r === 'wrong') {
      setWrong(true)
      navigator.vibrate?.(120)
      setTimeout(() => { setWrong(false); setEntry('') }, 550)
    }
  }, [entry, wrong])

  // Desktop: type the digits too.
  useEffect(() => {
    if (open) return
    const onKey = e => {
      if (/^[0-9]$/.test(e.key)) press(e.key)
      else if (e.key === 'Backspace') press('del')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, press])

  if (open) return children

  return (
    <div className="gate" role="dialog" aria-modal="true" aria-label="Enter code">
      <div className="gate-box"><h1 className="sr-only">Enter code</h1>
        <div className="gate-brand">
          <span className="gate-title">Salt Lake City</span>
          <span className="gate-sub">1-800-GOT-JUNK</span>
        </div>
        <p className="gate-prompt">Enter code</p>
        <div className={`gate-dots ${wrong ? 'wrong' : ''}`} aria-live="polite" aria-label={`${entry.length} of ${GATE_CODE.length} digits`}>
          {Array.from({ length: GATE_CODE.length }, (_, i) => <i key={i} className={i < entry.length ? 'on' : ''} />)}
        </div>
        <p className="gate-msg" aria-live="assertive">{wrong ? 'Wrong code' : ''}</p>
        <div className="gate-pad">
          {KEYS.map((k, i) => k === '' ? <span key={i} /> : (
            <button key={i} type="button" className={`gate-key ${k === 'del' ? 'del' : ''}`} onClick={() => press(k)}
              aria-label={k === 'del' ? 'Delete' : k}>
              {k === 'del' ? (
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/><line x1="18" y1="9" x2="12" y2="15"/><line x1="12" y1="9" x2="18" y2="15"/></svg>
              ) : (
                <><b>{k}</b><small>{LETTERS[k] || ''}</small></>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
