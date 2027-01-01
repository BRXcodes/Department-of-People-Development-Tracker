import React, { useEffect, useMemo, useState } from 'react'
import { fetchFuelLogs, updateFuelLog, photoUrl } from '../eodData'
import { needsAttention, missingFuel, sumFuel, sumByTruck, approveFuelLog, plausible, forMonth, monthLabel, REBATE_PER_GAL } from '../fuelLogic'
import { getMyName } from '../fleetData'
import { truckNumber } from '../fleetLogic'
import FIcon from './FleetIcons'
import './Fleet.css'
import './Eod.css'
import './FleetFuel.css'

const thisMonth = () => new Date().toISOString().slice(0, 7)
const money = n => (n == null ? '—' : `$${n.toFixed(2)}`)

// One row in the "needs your attention" review list: the photo, OCR's guess (editable), approve or correct.
function ReviewRow({ row, onDone }) {
  const [total, setTotal] = useState(row.entered_total ?? '')
  const [gallons, setGallons] = useState(row.entered_gallons ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const t = parseFloat(total), g = parseFloat(gallons)
  const ok = plausible(t, g)
  async function save() {
    if (!ok || busy) return
    setBusy(true); setErr(null)
    try {
      const updated = approveFuelLog(row, Math.round(t * 100) / 100, Math.round(g * 100) / 100, getMyName() || 'Manager')
      await updateFuelLog(row.id, { total: updated.total, gallons: updated.gallons, price_per_gal: updated.price_per_gal, source: updated.source, approved: true, approved_by: updated.approved_by, approved_at: updated.approved_at })
      onDone(updated)
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }
  return (
    <div className="fuel-review">
      <button type="button" className="fuel-photo-btn" onClick={() => window.open(photoUrl(row.photo_path), '_blank', 'noopener')}>
        <img src={photoUrl(row.photo_path)} alt="Pump screen" loading="lazy" />
      </button>
      <div className="fuel-review-main">
        <p className="fuel-review-who">{row.truck_name} · {row.logged_by || 'unknown'} · {new Date(row.logged_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</p>
        <div className="fuel-review-fields">
          <label>$ total<input className="field-input" inputMode="decimal" value={total} onChange={e => setTotal(e.target.value)} placeholder="0.00" /></label>
          <label>Gallons<input className="field-input" inputMode="decimal" value={gallons} onChange={e => setGallons(e.target.value)} placeholder="0.00" /></label>
        </div>
        {Number.isFinite(t) && Number.isFinite(g) && g > 0 && <p className="fuel-review-calc">{ok ? `= $${(t / g).toFixed(2)}/gal` : "Doesn't look right — check the photo"}</p>}
        {row.entered_total == null && row.entered_gallons == null && <p className="fuel-review-calc muted">No numbers entered — read them off the photo.</p>}
        {err && <p className="fl-error">{err}</p>}
        <button type="button" className="btn btn-primary fuel-approve" disabled={!ok || busy} onClick={save}>{busy ? 'Saving…' : 'Approve'}</button>
      </div>
    </div>
  )
}

export default function FleetFuel({ trucks, isManager }) {
  const [state, setState] = useState({ loading: true, rows: [], missingTable: false, error: null })
  const [month, setMonth] = useState(thisMonth())
  const load = () => fetchFuelLogs(120).then(r => setState({ loading: false, ...r }))
  useEffect(() => { load() }, [])
  const pending = useMemo(() => needsAttention(state.rows), [state.rows])
  const missing = useMemo(() => missingFuel(state.rows, trucks), [state.rows, trucks])
  const monthRows = useMemo(() => forMonth(state.rows, month), [state.rows, month])
  const totals = useMemo(() => sumFuel(monthRows), [monthRows])
  const byTruck = useMemo(() => sumByTruck(monthRows).sort((a, b) => truckNumber(a.truckName) - truckNumber(b.truckName)), [monthRows])
  const months = useMemo(() => {
    const set = new Set(state.rows.map(r => String(r.day || '').slice(0, 7)))
    set.add(thisMonth())
    return [...set].sort().reverse()
  }, [state.rows])

  if (!isManager) return <div className="fuel-page"><p className="fl-empty">Fuel tracking is for managers.</p></div>

  return (
    <div className="fuel-page">
      <div className="page-head">
        <div>
          <h2 className="page-title">Fuel</h2>
          <p className="page-sub">Pump-photo gallons and spend, for the 15¢/gal rebate audit.</p>
        </div>
      </div>
      {state.missingTable && (
        <div className="hq-banner">Fuel tracking needs one-time setup. Run <code>supabase/fuel_logs.sql</code> in Supabase, then reload.</div>
      )}
      {state.error && <p className="fl-error">Couldn't load fuel logs: {state.error.message} <button className="fl-link" onClick={load}>Try again</button></p>}

      {pending.length > 0 && (
        <section className="fuel-section">
          <h3 className="fuel-h">Needs your attention <span className="fl-filter-n">{pending.length}</span></h3>
          <div className="fuel-review-list">
            {pending.map(row => (
              <ReviewRow key={row.id} row={row} onDone={updated => setState(s => ({ ...s, rows: s.rows.map(r => r.id === row.id ? updated : r) }))} />
            ))}
          </div>
        </section>
      )}
      {!state.loading && pending.length === 0 && !state.missingTable && (
        <div className="fl-allclear"><span className="fl-allclear-check"><FIcon name="check" size={26} stroke={3} /></span>All fuel photos reviewed.</div>
      )}

      {missing.length > 0 && (
        <section className="fuel-section">
          <h3 className="fuel-h">Trucks missing a fuel receipt <span className="fl-filter-n">{missing.length}</span></h3>
          <p className="page-sub">No fuel log in over 28 hours. Worth a quick write-up if the truck was actually gassed up and nobody logged it.</p>
          <ul className="fuel-missing-list">
            {missing.map(({ truck, hours }) => (
              <li key={truck.id}><FIcon name="fuel" size={16} stroke={2.4} /><b>{truck.name}</b>{hours == null ? <span>no fuel log on file</span> : <span>{Math.floor(hours)}h since last fuel log</span>}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="fuel-section">
        <div className="fuel-month-head">
          <h3 className="fuel-h">Monthly totals</h3>
          <select className="field-input fuel-month-pick" value={month} onChange={e => setMonth(e.target.value)}>
            {months.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
        </div>
        <div className="fuel-totals">
          <div><b>{totals.gallons.toFixed(2)}</b><span>gallons</span></div>
          <div><b>{money(totals.total)}</b><span>spent (pre-rebate)</span></div>
          <div><b>{money(totals.avgPrice)}</b><span>avg $/gal</span></div>
          <div className="good"><b>{money(totals.expectedRebate)}</b><span>expected rebate ({REBATE_PER_GAL * 100}¢/gal)</span></div>
        </div>
        {byTruck.length > 0 && (
          <table className="fuel-table">
            <thead><tr><th>Truck</th><th>Fills</th><th>Gallons</th><th>Spent</th><th>Avg $/gal</th></tr></thead>
            <tbody>
              {byTruck.map(t => (
                <tr key={t.truckId}><td>{t.truckName}</td><td>{t.fills}</td><td>{t.gallons.toFixed(2)}</td><td>{money(t.total)}</td><td>{money(t.avgPrice)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        {byTruck.length === 0 && !state.loading && <p className="fl-empty">No approved fuel logs for {monthLabel(month)} yet.</p>}
      </section>
    </div>
  )
}
