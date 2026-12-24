import React, { useEffect, useMemo, useState } from 'react'
import { uid } from '../store'
import { CATEGORIES, CATEGORY, findDuplicate, truckNumber, daysOpen, ageLabel } from '../fleetLogic'
import { insertIssue, updateIssue, deleteIssue, bumpIssue, fetchOpenForTruck, hasFleetColumns, toLocal, getMyName, setMyName } from '../fleetData'
import { useFleetSync } from '../fleetSync'
import FIcon from './FleetIcons'
import './Fleet.css'

// Report a problem in as few taps as possible:
// pick truck (skipped when known) -> tap what's wrong (saves immediately) -> optional extras.
export default function FleetReport({ trucks, tasks, presetTruckId = null, setTasks, onClose }) {
  const [truckId, setTruckId] = useState(presetTruckId)
  const [step, setStep] = useState(presetTruckId ? 'what' : 'truck')
  const [otherTitle, setOtherTitle] = useState('')
  const [dup, setDup] = useState(null)       // { issue, category }
  const [result, setResult] = useState(null) // { mode: 'new'|'bump', issue, before }
  const [note, setNote] = useState('')
  const [down, setDown] = useState(false)
  const [name, setName] = useState(getMyName())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [stuck, setStuck] = useState(false)   // extras failed to save: offer retry or close anyway
  const [colsReady, setColsReady] = useState(true)
  useEffect(() => { hasFleetColumns().then(setColsReady) }, [])
  const truckIds = useMemo(() => trucks.map(t => t.id), [trucks])
  useFleetSync(truckIds, setTasks)

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') finish(stuck) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const sortedTrucks = useMemo(() => [...trucks].sort((a, b) => truckNumber(a.name) - truckNumber(b.name)), [trucks])
  const truck = trucks.find(t => t.id === truckId)
  const openCount = id => tasks.filter(t => t.memberId === id && !t.resolved_at).length

  function pickTruck(id) { setTruckId(id); setStep('what') }

  async function pickCategory(key) {
    if (key === 'other') { setStep('other'); return }
    if (busy) return
    let existing = findDuplicate(truckId, key, tasks)
    if (!existing) {
      // Another phone may have reported this a moment ago. Check the database, fail soft if offline.
      setBusy(true)
      try {
        const fresh = await fetchOpenForTruck(truckId)
        existing = findDuplicate(truckId, key, fresh)
        if (existing) setTasks(prev => (prev.some(t => t.id === existing.id) ? prev : [...prev, existing]))
      } catch { /* save anyway */ }
      setBusy(false)
    }
    if (existing) { setDup({ issue: existing, category: key }); setStep('dup'); return }
    saveNew(key, CATEGORY[key].label)
  }

  async function saveNew(category, title) {
    if (busy) return
    setBusy(true); setError(null)
    const now = new Date().toISOString()
    const row = {
      id: uid(), name: title, description: '', member_id: truckId, days: ['issue'],
      priority: CATEGORY[category].priority, due_date: null,
      category, reported_by: getMyName() || null, reported_at: now, last_reported_at: now, report_count: 1, down: false,
    }
    try {
      await insertIssue(row)
      setTasks(prev => [...prev, toLocal(row)])
      setResult({ mode: 'new', issue: row })
      setStep('done')
    } catch (e) {
      setError(e.message)
    } finally { setBusy(false) }
  }

  async function bumpExisting() {
    if (busy) return
    setBusy(true); setError(null)
    const issue = dup.issue
    try {
      const { fields, before } = await bumpIssue(issue.id)
      before.down = !!issue.down; before.priority = issue.priority
      setTasks(prev => prev.map(t => (t.id === issue.id ? { ...t, ...fields } : t)))
      setResult({ mode: 'bump', issue: { ...issue, ...fields }, before })
      setDown(!!issue.down)
      setStep('done')
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  async function undo() {
    if (!result || busy) return
    setBusy(true)
    try {
      if (result.mode === 'new') {
        await deleteIssue(result.issue.id)
        setTasks(prev => prev.filter(t => t.id !== result.issue.id))
      } else {
        const back = { ...result.before }
        await updateIssue(result.issue.id, back)
        setTasks(prev => prev.map(t => (t.id === result.issue.id ? { ...t, ...back } : t)))
      }
      onClose()
    } catch (e) { setError(e.message); setBusy(false) }
  }

  // "Can't drive it" is saved the moment it is tapped, so closing the app cannot lose it.
  async function toggleDown(on) {
    if (!result || busy) return
    const prevDown = down
    setDown(on); setError(null)
    const base = result.mode === 'bump' ? (result.before.priority || result.issue.priority) : (CATEGORY[result.issue.category]?.priority || 'medium')
    const fields = on ? { down: true, priority: 'urgent' } : { down: false, priority: result.mode === 'bump' ? base : CATEGORY[result.issue.category]?.priority || 'medium' }
    try {
      await updateIssue(result.issue.id, fields)
      setTasks(prev => prev.map(t => (t.id === result.issue.id ? { ...t, ...fields } : t)))
    } catch (e) { setDown(prevDown); setError(e.message) }
  }

  // Save the optional extras (note, name) when closing the done screen.
  async function finish(force = false) {
    if (step !== 'done' || !result || force === true) { onClose(); return }
    const fields = {}
    const savedName = setMyName(name)
    if (savedName && !result.issue.reported_by && result.mode === 'new') fields.reported_by = savedName
    if (note.trim()) {
      const prev = result.issue.description || ''
      const line = result.mode === 'bump' && savedName ? `${note.trim()} (${savedName})` : note.trim()
      fields.description = prev ? `${prev}\n${line}` : line
    }
    if (Object.keys(fields).length) {
      try {
        await updateIssue(result.issue.id, fields)
        setTasks(prev => prev.map(t => (t.id === result.issue.id ? { ...t, ...fields } : t)))
      } catch (e) { setError(e.message); setStuck(true); return }
    }
    onClose()
  }

  const catLabel = key => CATEGORY[key]?.label || 'Issue'

  return (
    <div className="fr-overlay" onClick={() => finish()}>
      <div className="fr-sheet" role="dialog" aria-modal="true" aria-label="Report a truck problem" onClick={e => e.stopPropagation()}>
        <div className="fr-grab" aria-hidden="true" />
        <div className="fr-head">
          {step === 'what' && !presetTruckId && (
            <button className="fr-back" onClick={() => setStep('truck')}>‹ Trucks</button>
          )}
          {(step === 'other' || step === 'dup') && (
            <button className="fr-back" onClick={() => setStep('what')}>‹ Back</button>
          )}
          <h2 className="fr-title">
            {step === 'truck' && 'Which truck?'}
            {(step === 'what' || step === 'other') && <>What's wrong with <span>{truck?.name}</span>?</>}
            {step === 'dup' && 'Already reported'}
            {step === 'done' && (result?.mode === 'bump' ? 'Report added' : 'Reported')}
          </h2>
          <button className="fr-close" onClick={() => finish()} aria-label="Close"><FIcon name="x" /></button>
        </div>

        {error && <p className="fr-error" role="alert">Couldn't save: {error}</p>}

        {step === 'truck' && (
          <div className="fr-trucks">
            {sortedTrucks.map(t => {
              const n = openCount(t.id)
              return (
                <button key={t.id} className="fr-truck" onClick={() => pickTruck(t.id)}>
                  <span className="fr-truck-num">{t.name.replace(/^truck\s*/i, '')}</span>
                  <span className="fr-truck-sub">{n ? `${n} open` : 'All clear'}</span>
                </button>
              )
            })}
          </div>
        )}

        {step === 'what' && (
          <div className="fr-cats">
            {CATEGORIES.map(c => (
              <button key={c.key} className={`fr-cat p-${c.priority}`} onClick={() => pickCategory(c.key)} disabled={busy}>
                <span className="fr-cat-icon"><FIcon name={c.icon} size={22} /></span>
                <span className="fr-cat-label">{c.label}</span>
              </button>
            ))}
          </div>
        )}

        {step === 'other' && (
          <form className="fr-other" onSubmit={e => { e.preventDefault(); if (otherTitle.trim()) saveNew('other', otherTitle.trim()) }}>
            <input className="field-input" autoFocus value={otherTitle} onChange={e => setOtherTitle(e.target.value)} placeholder="e.g. Gas cap missing" />
            <button className="btn-confirm fr-big" disabled={!otherTitle.trim() || busy}>Report it</button>
          </form>
        )}

        {step === 'dup' && dup && (
          <div className="fr-dup">
            <p>
              <strong>{truck?.name}</strong> already has an open <strong>{catLabel(dup.category)}</strong> issue:
              <span className="fr-dup-issue">
                “{dup.issue.name}”
                {daysOpen(dup.issue) != null && ` · ${ageLabel(daysOpen(dup.issue))} old`}
                {(dup.issue.report_count || 1) > 1 && ` · reported ${dup.issue.report_count}×`}
              </span>
            </p>
            <button className="btn-confirm fr-big" onClick={bumpExisting} disabled={busy}>Same problem</button>
            <button className="fr-secondary" onClick={() => saveNew(dup.category, catLabel(dup.category))} disabled={busy}>It's a different one</button>
          </div>
        )}

        {step === 'done' && result && (
          <div className="fr-done">
            <div className="fr-done-check"><FIcon name="check" size={30} stroke={3} /></div>
            <p className="fr-done-text">
              {result.mode === 'bump'
                ? <>Added to <strong>{result.issue.name}</strong> on {truck?.name} (now {result.issue.report_count} reports).</>
                : <><strong>{result.issue.name}</strong> on {truck?.name}. That's it, the fleet manager will see it.</>}
            </p>

            <label className={`fr-toggle ${down ? 'on' : ''}`}>
              <input type="checkbox" checked={down} onChange={e => toggleDown(e.target.checked)} disabled={busy} />
              <FIcon name="stop" size={18} />
              <span>Can't drive it</span>
            </label>

            <textarea className="field-input" rows={2} value={note} onChange={e => setNote(e.target.value)}
              placeholder="Add a detail (optional): which side, how bad..." />

            {!getMyName() && (
              <input className="field-input" value={name} onChange={e => setName(e.target.value)} placeholder="Your name (optional, remembered on this phone)" />
            )}

            <div className="fr-done-actions">
              <button className="fr-secondary" onClick={undo} disabled={busy}><FIcon name="undo" size={15} /> Undo</button>
              <button className="btn-confirm fr-big" onClick={() => finish()} disabled={busy}>{stuck ? 'Retry' : 'Done'}</button>
            </div>
            {stuck && <button className="fr-secondary fr-close-anyway" onClick={() => onClose()}>Close anyway</button>}
            {!colsReady && <p className="fr-warn">Heads up: "Can't drive" and names are not saved on this server yet. Tell the fleet manager.</p>}
          </div>
        )}
      </div>
    </div>
  )
}

