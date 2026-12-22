import React, { useState, useEffect, useMemo, useRef } from 'react'
import { supabase } from '../supabase'
import { PALETTE_TABS } from '../nav'
import './Palette.css'

const TABS = PALETTE_TABS
let peopleCache = null, peopleAt = 0 // fetched once per page load, not on every open
export default function Palette({ open, onClose, onGoTab, onGoPerson }) {
  const [people, setPeople] = useState(peopleCache || [])
  const [q, setQ] = useState('')
  const [cursor, setCursor] = useState(0)
  const inputRef = useRef(null)

  useEffect(() => {
    if (!open) return
    setQ('')
    setCursor(0)
    setTimeout(() => inputRef.current?.focus(), 0)
    if (!peopleCache || Date.now() - peopleAt > 300000) supabase.from('attendance_members').select('id, name').order('name').then(({ data }) => { if (data) { peopleCache = data; peopleAt = Date.now() } setPeople(data || []) })
  }, [open])

  const results = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const match = s => !needle || s.toLowerCase().includes(needle)
    const tabs = TABS.filter(t => match(t.label)).map(t => ({ key: 'tab-' + t.view, label: t.label, hint: 'Go to tab', run: () => onGoTab(t.view) }))
    const ppl = people.filter(p => match(p.name)).slice(0, 12).map(p => ({ key: 'p-' + p.id, label: p.name, hint: 'Open profile', run: () => onGoPerson(p.id) }))
    // When typing, people first. When empty, tabs first.
    return needle ? [...ppl, ...tabs] : [...tabs, ...ppl]
  }, [q, people, onGoTab, onGoPerson])

  useEffect(() => { setCursor(0) }, [q])

  if (!open) return null

  function onKeyDown(e) {
    if (e.key === 'Escape') { onClose(); return }
    if (e.key === 'ArrowDown') { e.preventDefault(); setCursor(c => Math.min(c + 1, results.length - 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setCursor(c => Math.max(c - 1, 0)) }
    if (e.key === 'Enter') {
      e.preventDefault()
      const r = results[cursor]
      if (r) { r.run(); onClose() }
    }
  }

  return (
    <div className="pal-overlay" onClick={onClose}>
      <div className="pal" role="dialog" aria-modal="true" aria-label="Search people and pages" onClick={e => e.stopPropagation()} onKeyDown={onKeyDown}>
        <input
          ref={inputRef}
          aria-label="Search"
          className="pal-input"
          placeholder="Jump to a person or tab..."
          value={q}
          onChange={e => setQ(e.target.value)}
        />
        <div className="pal-list">
          {results.length === 0 && <div className="pal-empty">No matches</div>}
          {results.map((r, i) => (
            <button
              key={r.key}
              className={`pal-item ${i === cursor ? 'active' : ''}`}
              onMouseEnter={() => setCursor(i)}
              onClick={() => { r.run(); onClose() }}
            >
              <span>{r.label}</span>
              <span className="pal-hint">{r.hint}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
