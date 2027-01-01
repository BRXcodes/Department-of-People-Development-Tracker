import React, { useEffect, useMemo, useRef, useState } from 'react'
import { uid } from '../store'
import { LOADS, DUMPS, GAS, LOW_GAS, PHOTO_SLOTS, missingForSubmit, buildReport, photoPath, sodToolPath, statusLabel, gasLabel } from '../eodLogic'
import { compressImage, uploadPhoto, photoUrl, insertReport, returnSodTools, saveDraft, loadDraft, clearDraft } from '../eodData'
import { returnSlotLabel } from '../sodLogic'
import { getMyName, setMyName } from '../fleetData'
import { truckNumber } from '../fleetLogic'
import FIcon from './FleetIcons'
import './Fleet.css'
import './Eod.css'

import { denverToday } from '../dates'
const todayStr = () => denverToday()
const emptyForm = truckId => ({ truckId: truckId || null, load: null, dump: null, gas: null, gasNote: '', name: getMyName(), photos: {} })

export default function EodForm({ trucks, downs = {}, presetTruckId = null, onClose, onSubmitted, toolReturns = {} }) {
  // A draft is restored only when the form opens on a specific truck.
  const [form, setForm] = useState(() => {
    const draft = presetTruckId ? loadDraft(presetTruckId) : null
    return draft ? { ...draft, name: draft.name || getMyName() } : emptyForm(presetTruckId)
  })
  const [restored] = useState(() => !!(presetTruckId && loadDraft(presetTruckId)))
  const idRef = useRef(null)                      // one report id per form, so a retry can't make a second row
  if (!idRef.current) idRef.current = uid()
  const [previews, setPreviews] = useState({})    // slot -> object URL
  const [uploads, setUploads] = useState({})      // slot -> 'uploading' | 'error'
  const [uploadErr, setUploadErr] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)
  const blobs = useRef({})                        // slot -> compressed blob, kept for retry
  const [ret, setRet] = useState(null)            // returned-tool photo: { preview, path, state }

  const truck = trucks.find(t => t.id === form.truckId)
  const owedReturn = form.truckId ? toolReturns[form.truckId] : null  // SOD row for this truck that took tools, not yet returned
  const sortedTrucks = useMemo(() => [...trucks].sort((a, b) => truckNumber(a.name) - truckNumber(b.name)), [trucks])
  const busyUploading = Object.values(uploads).includes('uploading') || ret?.state === 'uploading'
  const missing = [...missingForSubmit(form), ...(owedReturn && ret?.state !== 'ok' ? ['tool return photo'] : [])]

  // Keep a draft so a locked phone or reload doesn't lose the uploaded photos.
  useEffect(() => { if (!done && form.truckId) saveDraft(form) }, [form, done])
  useEffect(() => () => Object.values(previews).forEach(u => URL.revokeObjectURL(u)), []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const warn = e => { if (busyUploading || submitting) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busyUploading, submitting])

  const set = patch => setForm(f => ({ ...f, ...patch }))

  async function startUpload(slot, blob, takenAt) {
    setUploads(u => ({ ...u, [slot]: 'uploading' }))
    setUploadErr(e => ({ ...e, [slot]: null }))
    const path = photoPath(todayStr(), truckNumber(truck?.name || '') === Infinity ? 'x' : truckNumber(truck.name), slot, uid())
    try {
      await uploadPhoto(blob, path)
      setForm(f => ({ ...f, photos: { ...f.photos, [slot]: { path, takenAt } } }))
      setUploads(u => { const n = { ...u }; delete n[slot]; return n })
    } catch (e) {
      setUploads(u => ({ ...u, [slot]: 'error' }))
      setUploadErr(er => ({ ...er, [slot]: e.message }))
    }
  }

  async function onPhoto(slot, file) {
    if (!file) return
    // When the file was created. For a fresh camera shot this is "now"; an old gallery photo shows its real age.
    const takenAt = new Date(file.lastModified || Date.now()).toISOString()
    setForm(f => { const p = { ...f.photos }; delete p[slot]; return { ...f, photos: p } })
    try {
      const blob = await compressImage(file)
      blobs.current[slot] = { blob, takenAt }
      setPreviews(p => { if (p[slot]) URL.revokeObjectURL(p[slot]); return { ...p, [slot]: URL.createObjectURL(blob) } })
      await startUpload(slot, blob, takenAt)
    } catch (e) {
      setUploads(u => ({ ...u, [slot]: 'error' }))
      setUploadErr(er => ({ ...er, [slot]: e.message }))
    }
  }

  function retry(slot) {
    const b = blobs.current[slot]
    if (b) startUpload(slot, b.blob, b.takenAt)
  }

  // Returned-tool photo (only shown when this truck took tools at Start of Day and hasn't returned them).
  async function onReturnPhoto(file) {
    if (!file || !truck) return
    setRet({ preview: null, path: null, state: 'uploading' })
    try {
      const blob = await compressImage(file)
      const preview = URL.createObjectURL(blob)
      setRet({ preview, path: null, state: 'uploading' })
      const num = truckNumber(truck.name) === Infinity ? 'x' : truckNumber(truck.name)
      const path = sodToolPath(todayStr(), num, 'return', uid())
      await uploadPhoto(blob, path)
      setRet({ preview, path, state: 'ok' })
    } catch (e) {
      setRet(p => ({ ...(p || {}), state: 'error' }))
    }
  }

  async function submit() {
    if (missing.length || busyUploading || submitting) return
    setSubmitting(true); setError(null)
    const row = buildReport(form, truck.name, idRef.current)
    try {
      await insertReport(row)
      if (owedReturn && ret?.path) {
        try { await returnSodTools(owedReturn.id, ret.path) } catch { /* EOD still sent; the return can be redone */ }
      }
      setMyName(form.name)
      clearDraft()
      const saved = { ...row, submitted_at: new Date().toISOString() }
      setDone(saved)
      onSubmitted?.(saved)
    } catch (e) {
      setError(/does not exist|schema cache/i.test(e.message)
        ? 'End of Day isn\'t set up yet. A manager needs to run supabase/eod_tables.sql.'
        : `Couldn't send: ${e.message}. Your photos are saved; try again.`)
    } finally { setSubmitting(false) }
  }

  function close() {
    if (!done && (busyUploading || submitting)) return
    onClose()
  }

  return (
    <div className="fr-overlay" onClick={close}>
      <div className="fr-sheet eod-sheet" role="dialog" aria-modal="true" aria-label="End of day check-in" onClick={e => e.stopPropagation()}>
        <div className="fr-grab" aria-hidden="true" />
        <div className="fr-head">
          {truck && !presetTruckId && !done && (
            <button className="fr-back" onClick={() => setForm(emptyForm(null))}>‹ Trucks</button>
          )}
          <h2 className="fr-title">
            {done ? 'EOD sent' : truck ? <>End of day · <span>{truck.name}</span></> : 'End of day: which truck?'}
          </h2>
          <button className="fr-close" onClick={close} aria-label="Close"><FIcon name="x" /></button>
        </div>

        {done ? (
          <div className="fr-done">
            <div className="fr-done-check"><FIcon name="check" size={30} stroke={3} /></div>
            <p className="fr-done-text"><strong>{done.truck_name}</strong> · {statusLabel(done)} · {gasLabel(done.gas)}<br />The morning operator will see it in the yard list.</p>
            <button className="btn-confirm fr-big" onClick={onClose}>Done</button>
          </div>
        ) : !truck ? (
          <div className="fr-trucks">
            {sortedTrucks.map(t => (
              <button key={t.id} className={`fr-truck ${downs[t.id] ? 'down' : ''}`} onClick={() => set({ truckId: t.id })}>
                <span className="fr-truck-num">{t.name.replace(/^truck\s*/i, '')}</span>
                {downs[t.id] && <span className="fr-truck-sub">Can't drive</span>}
              </button>
            ))}
          </div>
        ) : (
          <div className="eod-form">
            {restored && <p className="eod-restored">Picked up where you left off.</p>}
            {downs[truck.id] && (
              <p className="eod-down-box small"><strong>{truck.name} is marked "Can't drive" on the Fleet board.</strong> It shouldn't go out tomorrow. You can still send its EOD.</p>
            )}

            <section>
              <h3 className="eod-q">What's in the truck?</h3>
              <div className="eod-seg three">
                {LOADS.map(l => (
                  <button key={l.key} className={`eod-opt ${form.load === l.key ? 'on' : ''} load-${l.key}`}
                    onClick={() => set({ load: l.key, dump: l.key === 'mt' ? null : form.dump })} aria-pressed={form.load === l.key}>
                    <b>{l.label}</b><small>{l.hint}</small>
                  </button>
                ))}
              </div>
            </section>

            {form.load && form.load !== 'mt' && (
              <section>
                <h3 className="eod-q">Where does it dump?</h3>
                <div className="eod-seg two">
                  {DUMPS.map(d => (
                    <button key={d.key} className={`eod-opt ${form.dump === d.key ? 'on' : ''}`} onClick={() => set({ dump: d.key })} aria-pressed={form.dump === d.key}>
                      <b>{d.label}</b><small>{d.hint}</small>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <section>
              <h3 className="eod-q">Gas</h3>
              <div className="eod-seg four">
                {GAS.map(g => (
                  <button key={g.key} className={`eod-opt gas ${form.gas === g.key ? 'on' : ''} ${LOW_GAS.has(g.key) ? 'low' : ''}`} onClick={() => set({ gas: g.key })} aria-pressed={form.gas === g.key}>
                    <span className="eod-gauge" data-level={g.key} aria-hidden="true"><i /><i /><i /><i /></span>
                    <b>{g.label}</b>
                  </button>
                ))}
              </div>
              {LOW_GAS.has(form.gas) && (
                <textarea className="field-input eod-gasnote" rows={2} autoFocus value={form.gasNote}
                  onChange={e => set({ gasNote: e.target.value })} placeholder="Why isn't it gassed up? (required)" />
              )}
            </section>

            <section>
              <h3 className="eod-q">Photos <span className="eod-q-sub">{PHOTO_SLOTS.filter(s => form.photos[s.key]).length} of 5</span></h3>
              <div className="eod-photos">
                {PHOTO_SLOTS.map(s => {
                  const ok = !!form.photos[s.key]
                  const state = uploads[s.key]
                  const src = previews[s.key] || (ok ? photoUrl(form.photos[s.key].path) : null)
                  return (
                    <div key={s.key} className={`eod-photo ${ok ? 'ok' : ''} ${state || ''}`}>
                      <label className="eod-photo-btn">
                        <input type="file" accept="image/*" capture="environment" onChange={e => { onPhoto(s.key, e.target.files?.[0]); e.target.value = '' }} />
                        {src ? <img src={src} alt={s.label} /> : <span className="eod-cam"><FIcon name="plus" size={22} stroke={2.4} /></span>}
                        {state === 'uploading' && <span className="eod-photo-state"><span className="eod-spin" /></span>}
                        {ok && !state && <span className="eod-photo-state ok"><FIcon name="check" size={14} stroke={3.2} /></span>}
                      </label>
                      <span className="eod-photo-label">{s.label}</span>
                      <span className="eod-photo-hint">{state === 'error' ? 'Upload failed' : ok ? 'Tap to retake' : s.hint}</span>
                      {state === 'error' && <button className="fl-link" onClick={() => retry(s.key)} title={uploadErr[s.key] || ''}>Retry</button>}
                    </div>
                  )
                })}
              </div>
            </section>

            {owedReturn && (
              <section>
                <h3 className="eod-q">{returnSlotLabel(owedReturn.tools)}</h3>
                <p className="eod-fuel-hint">Photograph these tools back in. Taken out this morning by {owedReturn.checked_out_by}.</p>
                <div className={`eod-photo wide ${ret?.state === 'ok' ? 'ok' : ''} ${ret?.state === 'uploading' ? 'uploading' : ''}`}>
                  <label className="eod-photo-btn">
                    <input type="file" accept="image/*" capture="environment" onChange={e => { onReturnPhoto(e.target.files?.[0]); e.target.value = '' }} />
                    {ret?.preview ? <img src={ret.preview} alt="Tools returned" /> : <span className="eod-cam"><FIcon name="plus" size={22} stroke={2.4} /> Photo of the tools back in</span>}
                    {ret?.state === 'uploading' && <span className="eod-photo-state"><span className="eod-spin" /></span>}
                    {ret?.state === 'ok' && <span className="eod-photo-state ok"><FIcon name="check" size={14} stroke={3.2} /></span>}
                  </label>
                  {ret?.state === 'error' && <span className="eod-photo-hint">Upload failed — tap to retake</span>}
                </div>
              </section>
            )}

            <section>
              <h3 className="eod-q">Submitted by</h3>
              <input className="field-input" value={form.name} onChange={e => set({ name: e.target.value })} placeholder="Your name" />
            </section>

            {error && <p className="fr-error">{error}</p>}

            <div className="eod-submit">
              <button className="btn-confirm fr-big" onClick={submit} disabled={missing.length > 0 || busyUploading || submitting}>
                {submitting ? 'Sending...' : busyUploading ? 'Uploading photos...' : 'Send End of Day'}
              </button>
              {missing.length > 0 && !busyUploading && <p className="eod-missing">Still need: {missing.join(', ')}</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
