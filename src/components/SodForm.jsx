import React, { useMemo, useRef, useState } from 'react'
import { uid } from '../store'
import { sodMotivePath, sodToolPath } from '../eodLogic'
import { compressImage, uploadPhoto, insertSod, saveCrew } from '../eodData'
import { buildSod, missingForSod } from '../sodLogic'
import { getMyName, setMyName } from '../fleetData'
import { truckNumber } from '../fleetLogic'
import { denverToday } from '../dates'
import FIcon from './FleetIcons'
import './Fleet.css'
import './Eod.css'
import './FleetFuel.css'

// Start of Day: a crew member checks out a truck in the morning. Motive screenshot (upload or photo),
// and optionally the extra tools they're taking (name + photo). Taking tools adds a required
// "Return" photo to that truck's EOD tonight. Also records who checked out the truck (crew for the day).
export default function SodForm({ trucks, presetTruckId = null, onClose, onSaved }) {
  const [truckId, setTruckId] = useState(presetTruckId)
  const [name, setName] = useState(getMyName())
  const [motive, setMotive] = useState(null)   // { preview, path, state }
  const [tookTools, setTookTools] = useState(false)
  const [tools, setTools] = useState('')
  const [toolPhoto, setToolPhoto] = useState(null) // { preview, path, state }
  const [clipboard, setClipboard] = useState('')
  const [phone, setPhone] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(false)
  const idRef = useRef(uid())
  const sortedTrucks = useMemo(() => [...trucks].sort((a, b) => truckNumber(a.name) - truckNumber(b.name)), [trucks])
  const truck = trucks.find(t => t.id === truckId)
  const form = { truckId, name, motiveDone: motive?.state === 'ok', tookTools, tools, toolPhotoDone: toolPhoto?.state === 'ok' }
  const missing = missingForSod(form)
  const busy = motive?.state === 'uploading' || toolPhoto?.state === 'uploading'

  async function upload(file, kind, setter) {
    if (!file || !truck) return
    setError(null)
    setter({ preview: null, path: null, state: 'uploading' })
    try {
      const blob = await compressImage(file)
      const preview = URL.createObjectURL(blob)
      setter({ preview, path: null, state: 'uploading' })
      const num = truckNumber(truck.name) === Infinity ? 'x' : truckNumber(truck.name)
      const path = kind === 'motive' ? sodMotivePath(denverToday(), num, idRef.current) : sodToolPath(denverToday(), num, 'tool', idRef.current)
      await uploadPhoto(blob, path)
      setter({ preview, path, state: 'ok' })
    } catch (e) {
      setter(p => ({ ...(p || {}), state: 'error' }))
      setError(e.message)
    }
  }

  async function submit() {
    if (missing.length || busy || saving) return
    setSaving(true); setError(null)
    try {
      const row = buildSod({
        id: idRef.current, truckId, truckName: truck.name, day: denverToday(), name,
        motivePhoto: motive.path, tookTools, tools, toolPhoto: tookTools ? toolPhoto.path : null,
        clipboard, phone,
      })
      await insertSod(row)
      // whoever checks out the truck is its crew for the day (feeds the EOD crew view)
      try { await saveCrew({ day: denverToday(), truck_id: truckId, truck_name: truck.name, people: [name.trim()], set_by: name.trim(), set_at: new Date().toISOString() }) } catch { /* crew table optional */ }
      setMyName(name)
      setDone(true)
      onSaved?.(row)
    } catch (e) {
      setError(e.missingTable ? 'Start of Day isn\'t set up yet. A manager needs to run supabase/sod_reports.sql.' : `Couldn't save: ${e.message}. Your photos are uploaded; try again.`)
    } finally { setSaving(false) }
  }

  return (
    <div className="fr-overlay" onClick={() => !saving && onClose()}>
      <div className="fr-sheet eod-sheet" role="dialog" aria-modal="true" aria-label="Start of day" onClick={e => e.stopPropagation()}>
        <div className="fr-grab" aria-hidden="true" />
        <div className="fr-head">
          {truck && !presetTruckId && !done && <button className="fr-back" onClick={() => setTruckId(null)}>‹ Trucks</button>}
          <h2 className="fr-title">{done ? 'Checked out' : truck ? <>Start of day · <span>{truck.name}</span></> : 'Start of day: which truck?'}</h2>
          <button className="fr-close" onClick={() => !saving && onClose()} aria-label="Close"><FIcon name="x" /></button>
        </div>

        {done ? (
          <div className="fr-done">
            <div className="fr-done-check"><FIcon name="check" size={30} stroke={3} /></div>
            <p className="fr-done-text"><strong>{truck.name}</strong> · {name.trim()}{(clipboard.trim() || phone.trim()) ? <><br />{[clipboard.trim() && `Clipboard ${clipboard.trim()}`, phone.trim() && `Phone ${phone.trim()}`].filter(Boolean).join(' · ')}</> : null}{tookTools ? <><br />Took: {tools.trim()} — remember to photograph it back in on EOD.</> : null}</p>
            <button className="btn-confirm fr-big" onClick={onClose}>Done</button>
          </div>
        ) : !truck ? (
          <div className="fr-trucks">
            {sortedTrucks.map(t => (
              <button key={t.id} className="fr-truck" onClick={() => setTruckId(t.id)}>
                <span className="fr-truck-num">{t.name.replace(/^truck\s*/i, '')}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="eod-form">
            <section>
              <h3 className="eod-q">Your name</h3>
              <input className="field-input" value={name} onChange={e => setName(e.target.value)} placeholder="Your name" autoComplete="name" />
            </section>
            <section>
              <h3 className="eod-q">Motive pre-trip</h3>
              <div className="eod-fuel">
                <label className="eod-fuel-btn">
                  {/* screenshot: allow upload from the gallery (no camera-only lock) */}
                  <input type="file" accept="image/*" onChange={e => { upload(e.target.files?.[0], 'motive', setMotive); e.target.value = '' }} />
                  {motive?.preview ? <img src={motive.preview} alt="Motive pre-trip" /> : <span className="eod-cam"><FIcon name="plus" size={22} stroke={2.4} /> Upload the Motive screenshot</span>}
                  {motive?.state === 'uploading' && <span className="eod-fuel-state"><span className="eod-spin" /></span>}
                </label>
                {motive?.state === 'error' && <p className="eod-fuel-hint err">Didn't upload. Tap to try again.</p>}
              </div>
            </section>
            <section>
              <h3 className="eod-q">Clipboard & phone <span className="eod-q-sub">if you took one</span></h3>
              <div className="eod-fuel-fields">
                <label>Clipboard<input className="field-input" value={clipboard} onChange={e => setClipboard(e.target.value)} placeholder="SLC1" /></label>
                <label>Phone<input className="field-input" value={phone} onChange={e => setPhone(e.target.value)} placeholder="UC1" /></label>
              </div>
            </section>
            <section>
              <label className="sod-check">
                <input type="checkbox" checked={tookTools} onChange={e => { setTookTools(e.target.checked); if (!e.target.checked) { setTools(''); setToolPhoto(null) } }} />
                <span>Taking extra tools?</span>
              </label>
              {tookTools && (
                <div className="sod-tools">
                  <input className="field-input" value={tools} onChange={e => setTools(e.target.value)} placeholder="Straps, Dolly, Sawzall" />
                  <div className="eod-fuel">
                    <label className="eod-fuel-btn">
                      {/* tool photo: camera only (proof, taken on the spot) */}
                      <input type="file" accept="image/*" capture="environment" onChange={e => { upload(e.target.files?.[0], 'tool', setToolPhoto); e.target.value = '' }} />
                      {toolPhoto?.preview ? <img src={toolPhoto.preview} alt="Tools taken" /> : <span className="eod-cam"><FIcon name="plus" size={22} stroke={2.4} /> Photo of the tools</span>}
                      {toolPhoto?.state === 'uploading' && <span className="eod-fuel-state"><span className="eod-spin" /></span>}
                    </label>
                    {toolPhoto?.state === 'error' && <p className="eod-fuel-hint err">Didn't upload. Tap to retake.</p>}
                  </div>
                </div>
              )}
            </section>
            {error && <p className="fr-error">{error}</p>}
            <div className="eod-submit">
              <button className="btn-confirm fr-big" onClick={submit} disabled={missing.length > 0 || busy || saving}>
                {saving ? 'Saving…' : busy ? 'Uploading…' : 'Check out truck'}
              </button>
              {missing.length > 0 && !busy && <p className="eod-missing">Still need: {missing.join(', ')}</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
