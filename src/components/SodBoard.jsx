import React, { useEffect, useMemo, useState } from 'react'
import { fetchSod, photoUrl } from '../eodData'
import { sodForDay, toolsOut } from '../sodLogic'
import { truckNumber } from '../fleetLogic'
import { denverToday } from '../dates'
import { timeLabel } from '../eodLogic'
import SodForm from './SodForm'
import DayToggle from './DayToggle'
import FIcon from './FleetIcons'
import './Fleet.css'
import './Eod.css'

// Start of Day tab: who checked out which truck this morning, and what tools are still out.
export default function SodBoard({ trucks, isManager, onSwitchTo }) {
  const [state, setState] = useState({ loading: true, rows: [], missingTable: false, error: null })
  const [form, setForm] = useState(null)   // { truckId } | null
  const [lightbox, setLightbox] = useState(null)
  const day = denverToday()
  const load = () => fetchSod(14).then(r => setState({ loading: false, ...r }))
  useEffect(() => { load() }, [])
  const today = useMemo(() => sodForDay(state.rows, day), [state.rows, day])
  const out = useMemo(() => toolsOut(state.rows, day), [state.rows, day])
  const byNum = (a, b) => truckNumber(a.truck_name) - truckNumber(b.truck_name)

  return (
    <div className="eod">
      <div className="page-head">
        <div>
          {onSwitchTo ? <DayToggle active="sod" onSwitch={onSwitchTo} /> : <h2 className="page-title">Start of Day</h2>}
          <p className="page-sub">
            {state.loading ? 'Loading…' : `${today.length} truck${today.length === 1 ? '' : 's'} checked out today${out.length ? ` · ${out.length} with tools out` : ''}`}
          </p>
        </div>
        <div className="eod-actions">
          <button className="btn btn-primary eod-cta" onClick={() => setForm({ truckId: null })}>
            <FIcon name="plus" size={16} stroke={2.6} /> Start of Day
          </button>
        </div>
      </div>

      {state.missingTable && (
        <div className="hq-empty"><strong>Start of Day isn't set up yet.</strong><span>Run supabase/sod_reports.sql in the Supabase SQL editor.</span></div>
      )}
      {state.error && <p className="fr-error">Couldn't load: {state.error.message} <button className="fl-link" onClick={load}>Try again</button></p>}

      {out.length > 0 && (
        <div className="sod-out">
          <b>Tools still out</b>
          {out.slice().sort(byNum).map((t, i) => <span key={i}>{t.truck_name}: {t.tools} <small>({t.by})</small></span>)}
        </div>
      )}

      {!state.loading && !state.missingTable && today.length === 0 && (
        <div className="fl-allclear"><span className="fl-allclear-check"><FIcon name="check" size={26} stroke={3} /></span>No trucks checked out yet today.</div>
      )}

      <div className="eod-list">
        {today.slice().sort(byNum).map(r => (
          <div key={r.id} className={`eod-row s-mt${r.took_tools && !r.tool_returned_photo ? ' sod-has-tools' : ''}`}>
            <span className="eod-row-num">{r.truck_name.replace(/^truck\s*/i, '')}</span>
            <span className="eod-row-main">
              <span className="eod-row-status">{r.checked_out_by}</span>
              <span className="eod-row-meta">Checked out {timeLabel(r.submitted_at)}</span>
              {(r.clipboard || r.phone) && (
                <span className="eod-row-crew">{[r.clipboard && `Clipboard ${r.clipboard}`, r.phone && `Phone ${r.phone}`].filter(Boolean).join(' · ')}</span>
              )}
              {r.took_tools && (
                <span className="eod-row-crew">
                  Took: {r.tools}{r.tool_returned_photo ? ' · returned ✓' : ' · not returned yet'}
                </span>
              )}
            </span>
            <span className="sod-thumbs">
              {r.motive_photo && <button className="eod-shot sm" onClick={() => setLightbox({ src: photoUrl(r.motive_photo), label: 'Motive pre-trip' })} title="Motive pre-trip"><img src={photoUrl(r.motive_photo)} alt="Motive" loading="lazy" onError={e => { e.currentTarget.parentElement.style.display = 'none' }} /></button>}
              {r.tool_photo && <button className="eod-shot sm" onClick={() => setLightbox({ src: photoUrl(r.tool_photo), label: 'Tools taken' })} title="Tools taken"><img src={photoUrl(r.tool_photo)} alt="Tools" loading="lazy" onError={e => { e.currentTarget.parentElement.style.display = 'none' }} /></button>}
              {r.tool_returned_photo && <button className="eod-shot sm" onClick={() => setLightbox({ src: photoUrl(r.tool_returned_photo), label: 'Tools returned' })} title="Tools returned"><img src={photoUrl(r.tool_returned_photo)} alt="Returned" loading="lazy" onError={e => { e.currentTarget.parentElement.style.display = 'none' }} /></button>}
            </span>
          </div>
        ))}
      </div>

      {form && <SodForm trucks={trucks} presetTruckId={form.truckId} onClose={() => setForm(null)} onSaved={() => { setForm(null); load() }} />}
      {lightbox && (
        <div className="eod-lightbox" onClick={() => setLightbox(null)}>
          <img src={lightbox.src} alt={lightbox.label} />
          <span>{lightbox.label}</span>
        </div>
      )}
    </div>
  )
}
