import React, { useMemo, useRef, useState } from 'react'
import { uid } from '../store'
import { fuelPhotoPath } from '../eodLogic'
import { compressImage, uploadPhoto, insertFuelLog } from '../eodData'
import { buildFuelLog, pricePerGal } from '../fuelLogic'
import { getMyName, setMyName } from '../fleetData'
import { truckNumber } from '../fleetLogic'
import { denverToday } from '../dates'
import FIcon from './FleetIcons'
import './Fleet.css'
import './Eod.css'
import './FleetFuel.css'

// Standalone "Log fuel": a crew member records one fill-up (pump photo + the two numbers off the pump).
// Separate from End of Day, because trucks gas up any time, not only at end of day.
export default function EodFuelLog({ trucks, presetTruckId = null, onClose, onSaved }) {
  const [truckId, setTruckId] = useState(presetTruckId)
  const [photo, setPhoto] = useState(null)   // { preview, path, state }
  const [total, setTotal] = useState('')
  const [gallons, setGallons] = useState('')
  const [name, setName] = useState(getMyName())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(false)
  const idRef = useRef(uid())
  const sortedTrucks = useMemo(() => [...trucks].sort((a, b) => truckNumber(a.name) - truckNumber(b.name)), [trucks])
  const truck = trucks.find(t => t.id === truckId)
  const t = parseFloat(total), g = parseFloat(gallons)
  const numbersOk = Number.isFinite(t) && t > 0 && Number.isFinite(g) && g > 0
  const ready = !!truckId && photo?.state === 'ok' && numbersOk && name.trim() && !saving

  async function onPhoto(file) {
    if (!file || !truck) return
    setError(null)
    setPhoto({ preview: null, path: null, state: 'uploading' })
    try {
      const blob = await compressImage(file)
      const preview = URL.createObjectURL(blob)
      setPhoto({ preview, path: null, state: 'uploading' })
      const path = fuelPhotoPath(denverToday(), truckNumber(truck.name) === Infinity ? 'x' : truckNumber(truck.name), idRef.current)
      await uploadPhoto(blob, path)
      setPhoto({ preview, path, state: 'ok' })
    } catch (e) {
      setPhoto(p => ({ ...(p || {}), state: 'error' }))
      setError(e.message)
    }
  }

  async function submit() {
    if (!ready) return
    setSaving(true); setError(null)
    try {
      const row = buildFuelLog({ id: idRef.current, truckId, truckName: truck.name, day: denverToday(), total, gallons, photoPath: photo.path, loggedBy: name.trim() })
      await insertFuelLog(row)
      setMyName(name)
      setDone(true)
      onSaved?.(row)
    } catch (e) {
      setError(e.missingTable ? 'Fuel tracking isn\'t set up yet. A manager needs to run supabase/fuel_logs.sql.' : `Couldn't save: ${e.message}. Your photo is uploaded; try again.`)
    } finally { setSaving(false) }
  }

  return (
    <div className="fr-overlay" onClick={() => !saving && onClose()}>
      <div className="fr-sheet eod-sheet" role="dialog" aria-modal="true" aria-label="Log fuel" onClick={e => e.stopPropagation()}>
        <div className="fr-grab" aria-hidden="true" />
        <div className="fr-head">
          {truck && !presetTruckId && !done && <button className="fr-back" onClick={() => setTruckId(null)}>‹ Trucks</button>}
          <h2 className="fr-title">{done ? 'Fuel logged' : truck ? <>Log fuel · <span>{truck.name}</span></> : 'Log fuel: which truck?'}</h2>
          <button className="fr-close" onClick={() => !saving && onClose()} aria-label="Close"><FIcon name="x" /></button>
        </div>

        {done ? (
          <div className="fr-done">
            <div className="fr-done-check"><FIcon name="check" size={30} stroke={3} /></div>
            <p className="fr-done-text"><strong>{truck.name}</strong> · {numbersOk ? `$${t.toFixed(2)} · ${g.toFixed(2)} gal ($${pricePerGal(t, g).toFixed(2)}/gal)` : ''}<br />A manager will confirm it.</p>
            <button className="btn-confirm fr-big" onClick={onClose}>Done</button>
          </div>
        ) : !truck ? (
          <div className="fr-trucks">
            {sortedTrucks.map(t2 => (
              <button key={t2.id} className="fr-truck" onClick={() => setTruckId(t2.id)}>
                <span className="fr-truck-num">{t2.name.replace(/^truck\s*/i, '')}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="eod-form">
            <section>
              <h3 className="eod-q">Photo of the pump screen</h3>
              <div className="eod-fuel">
                <label className="eod-fuel-btn">
                  <input type="file" accept="image/*" capture="environment" onChange={e => { onPhoto(e.target.files?.[0]); e.target.value = '' }} />
                  {photo?.preview ? <img src={photo.preview} alt="Pump screen" /> : <span className="eod-cam"><FIcon name="plus" size={22} stroke={2.4} /> Take the photo</span>}
                  {photo?.state === 'uploading' && <span className="eod-fuel-state"><span className="eod-spin" /></span>}
                </label>
                {photo?.state === 'error' && <p className="eod-fuel-hint err">Photo didn't upload. Tap to retake.</p>}
              </div>
            </section>
            <section>
              <h3 className="eod-q">Type what the pump shows</h3>
              <div className="eod-fuel-fields">
                <label>$ total<input className="field-input" inputMode="decimal" value={total} onChange={e => setTotal(e.target.value)} placeholder="26.81" /></label>
                <label>Gallons<input className="field-input" inputMode="decimal" value={gallons} onChange={e => setGallons(e.target.value)} placeholder="9.612" /></label>
              </div>
              {numbersOk && <p className="eod-fuel-hint">= ${pricePerGal(t, g).toFixed(2)}/gal</p>}
            </section>
            <section>
              <h3 className="eod-q">Logged by</h3>
              <input className="field-input" value={name} onChange={e => setName(e.target.value)} placeholder="Your name" />
            </section>
            {error && <p className="fr-error">{error}</p>}
            <div className="eod-submit">
              <button className="btn-confirm fr-big" onClick={submit} disabled={!ready}>
                {saving ? 'Saving…' : photo?.state === 'uploading' ? 'Uploading photo…' : 'Save fuel log'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
