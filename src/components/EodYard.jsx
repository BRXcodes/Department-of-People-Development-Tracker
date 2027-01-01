import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  reportFlags, isFresh, isFreshStatus, matchesFilter, daysAgo, ageLabel,
  statusLabel, gasLabel, PHOTO_SLOTS, timeLabel, PHOTO_DAYS, downByTruck, downText, LOADS, DUMPS, missingForUpdate, buildUpdate,
  yardStatus,
} from '../eodLogic'
import { loadYardStatus, insertStatusUpdate, photoUrl, cleanupOldPhotos, fetchCrew, fetchSod } from '../eodData'
import { crewFor, crewLabel, crewHistory, missingEod } from '../eodCrewLogic'
import { toolReturnDue } from '../sodLogic'
import { getMyName, setMyName } from '../fleetData'
import { uid } from '../store'
import { truckNumber } from '../fleetLogic'
import { denverToday, denverDayOf, denverWall } from '../dates'
import EodForm from './EodForm'
import EodFuelLog from './EodFuelLog'
import EodCrew from './EodCrew'
import DayToggle from './DayToggle'
import FIcon from './FleetIcons'
import './Fleet.css'
import './Eod.css'
const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'down', label: "Can't drive" },
  { key: 'mt', label: 'MT' },
  { key: 'partial', label: 'Partial' },
  { key: 'republic', label: 'Republic' },
  { key: 'ortiz', label: 'Ortiz' },
  { key: 'metal', label: 'Nelson' },
  { key: 'transfer', label: 'Transfer' },
  { key: 'none', label: 'No EOD' },
]
const SLOT_LABEL = Object.fromEntries(PHOTO_SLOTS.map(s => [s.key, s.label]))
// Color follows the truck's current status (last EOD or manager update), however old.
const statusClass = st => (!st ? 'none' : st.load === 'mt' ? 'mt' : st.load === 'partial' ? 'partial' : st.dump)
const today = () => denverToday()
function GasMeter({ gas }) {
  return <span className={`eod-gauge sm ${gas === '1/4' || gas === '1/2' ? 'low' : ''}`} data-level={gas} title={gasLabel(gas)} aria-label={gasLabel(gas)}><i /><i /><i /><i /></span>
}
// Managers: change a truck's load (and dump) with a comment, e.g. "SLC2 added their leftovers".
function StatusForm({ truck, st, missingTable, onSaved, onCancel }) {
  const [f, setF] = useState({ load: st?.load || null, dump: st?.dump || null, note: '', name: getMyName() })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = patch => setF(x => ({ ...x, ...patch }))
  const missing = missingForUpdate(f)
  async function save() {
    if (saving || missing.length || missingTable) return
    setSaving(true); setError('')
    try {
      setMyName(f.name.trim())
      const saved = await insertStatusUpdate(buildUpdate(f, truck, uid()))
      onSaved(saved)
    } catch (e) {
      setError(e.missingTable ? "Status updates aren't set up yet. Run supabase/eod_status_updates.sql in the Supabase SQL editor." : `Couldn't save: ${e.message}`)
    } finally { setSaving(false) }
  }
  return (
    <section className="eod-update" aria-label={`Update status for ${truck.name}`}>
      <h4>Update status</h4>
      {missingTable && <p className="eod-update-err">Not set up yet: run supabase/eod_status_updates.sql in the Supabase SQL editor.</p>}
      <div className="eod-seg three">
        {LOADS.map(l => (
          <button key={l.key} type="button" className={`eod-opt ${f.load === l.key ? 'on' : ''} load-${l.key}`} aria-pressed={f.load === l.key}
            onClick={() => set({ load: l.key, dump: l.key === 'mt' ? null : f.dump })}>
            <b>{l.label}</b><small>{l.hint}</small>
          </button>
        ))}
      </div>
      {f.load && f.load !== 'mt' && (
        <>
          <p className="eod-update-q">Where does it dump?</p>
          <div className="eod-seg two">
            {DUMPS.map(d => (
              <button key={d.key} type="button" className={`eod-opt ${f.dump === d.key ? 'on' : ''}`} aria-pressed={f.dump === d.key} onClick={() => set({ dump: d.key })}>
                <b>{d.label}</b><small>{d.hint}</small>
              </button>
            ))}
          </div>
        </>
      )}
      <label className="eod-update-q" htmlFor="eod-upd-note">Comment (optional)</label>
      <textarea id="eod-upd-note" className="field-input" rows={2} maxLength={200} value={f.note} onChange={e => set({ note: e.target.value })}
        placeholder="e.g. Team SLC2 added their leftovers" />
      <label className="eod-update-q" htmlFor="eod-upd-name">Your name</label>
      <input id="eod-upd-name" className="field-input" value={f.name} onChange={e => set({ name: e.target.value })} placeholder="Your name" autoComplete="name" />
      {error && <p className="eod-update-err">{error}</p>}
      <div className="eod-update-actions">
        <button type="button" className="btn-cancel" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="button" className="btn-confirm" onClick={save} disabled={saving || missing.length > 0 || missingTable}>{saving ? 'Saving...' : 'Save status'}</button>
      </div>
      {missing.length > 0 && <p className="eod-update-need">Still need: {missing.join(', ')}</p>}
    </section>
  )
}
export default function EodYard({ trucks, tasks = [], onReport, isManager = false, onSwitchTo }) {
  const [state, setState] = useState({ loading: true, reports: [], updates: [] })
  const trucksRef = useRef(trucks)
  trucksRef.current = trucks
  const [editing, setEditing] = useState(false) // manager status form open
  const [filter, setFilter] = useState('all')
  const [openId, setOpenId] = useState(null)
  const [form, setForm] = useState(null)       // { truckId } | null
  const [fuelLog, setFuelLog] = useState(null) // { truckId } | null — standalone "Log fuel" sheet
  const [lightbox, setLightbox] = useState(null)
  const [crew, setCrew] = useState([]) // eod_crew rows (who was in which truck); empty if the table isn't set up
  const [sod, setSod] = useState([])   // today's Start-of-Day rows, for the EOD tool-return slot
  const [showNone, setShowNone] = useState(false) // trucks with no EOD are folded into one row
  const handledHash = useRef(false)

  const load = useCallback(async () => {
    const y = await loadYardStatus(trucksRef.current.map(t => t.id), PHOTO_DAYS + 1)
    fetchCrew(14).then(c => setCrew(c.rows)).catch(() => {})
    fetchSod(3).then(s => setSod(s.rows)).catch(() => {})
    setState({ loading: false, reports: y.reports, updates: y.updates, error: y.error, missingTable: y.missingTable, updatesMissing: y.updatesMissing, updatesError: y.updatesError, partial: y.partial })
  }, [])

  useEffect(() => {
    load()
    cleanupOldPhotos(today()).catch(() => {})
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [load])

  // #eod=17 opens the form for Truck 17 (link saved on crew phones). Runs once, then clears the hash
  // so closing the form (or any re-render) doesn't reopen it.
  useEffect(() => {
    if (handledHash.current || !trucks.length) return
    const m = window.location.hash.match(/eod=(\d+)/)
    handledHash.current = true
    if (!m) return
    const t = trucks.find(x => truckNumber(x.name) === Number(m[1]))
    if (t) setForm({ truckId: t.id })
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
  }, [trucks])

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') { if (lightbox) setLightbox(null); else if (!form) setOpenId(null) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightbox, form])

  const { latest, latestUpd, byTruck } = useMemo(() => yardStatus(state.reports, state.updates, trucks.map(t => t.id)), [state.reports, state.updates, trucks])
  const downs = useMemo(() => downByTruck(tasks), [tasks])
  // Can't-drive trucks first (don't send them out), then trucks checked in (EOD or manager update), then the rest by number.
  const rows = useMemo(() => trucks
    .map(t => {
      const r = latest[t.id] || null
      const st = byTruck[t.id] || null
      const fresh = isFreshStatus(st)   // status is recent (EOD or manager update)
      const rfresh = isFresh(r)         // the EOD report itself is recent: gas, photos and flags belong to it
      const day = denverToday(), hour = denverWall().getHours()
      const crewToday = crewFor(crew, t.id, day)
      const missing = missingEod(crew, t.id, r?.submitted_at || null, day, hour, denverDayOf)
      return { truck: t, r, st, fresh, rfresh, flags: reportFlags(r), down: downs[t.id] || null, crewToday, missing }
    })
    // Can't-drive trucks sink to the bottom; above them, checked-in first, then by truck number.
    .sort((a, b) => (a.down ? 1 : 0) - (b.down ? 1 : 0) || (b.fresh ? 1 : 0) - (a.fresh ? 1 : 0) || truckNumber(a.truck.name) - truckNumber(b.truck.name)), [trucks, latest, byTruck, downs, crew])
  const counts = useMemo(() => Object.fromEntries(FILTERS.map(f => [f.key, rows.filter(x => matchesFilter(f.key, x.st, x.fresh, x.down)).length])), [rows])
  const shown = rows.filter(x => matchesFilter(filter, x.st, x.fresh, x.down))
  const downCount = rows.filter(x => x.down).length
  const running = rows.filter(x => !x.down)
  const submitted = running.filter(x => x.fresh).length
  const needsLook = running.filter(x => x.rfresh && x.flags.some(f => f.level !== 'muted')).length
  const open = rows.find(x => x.truck.id === openId)
  const history = open ? [
    ...state.reports.filter(r => r.truck_id === open.truck.id).map(r => ({ id: r.id, at: r.submitted_at, title: statusLabel(r), meta: `${gasLabel(r.gas)} · ${r.submitted_by}` })),
    ...state.updates.filter(u => u.truck_id === open.truck.id).map(u => ({ id: u.id, at: u.updated_at, title: statusLabel(u), meta: `Updated by ${u.updated_by}${u.note ? `: ${u.note}` : ''}` })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) : []
  function onSubmitted(saved) {
    setState(s => ({ ...s, reports: [saved, ...s.reports] }))
  }
  function onStatusSaved(saved) {
    setState(s => ({ ...s, updates: [saved, ...s.updates] }))
    setEditing(false)
  }
  const noEod = shown.filter(x => !x.down && !x.st) // never had an End of Day or an update
  const renderRow = ({ truck, r, st, rfresh, flags, down, crewToday, missing }) => (
    <button key={truck.id} className={`eod-row s-${statusClass(st)}${down ? ' is-down' : ''}`} onClick={() => { setOpenId(truck.id); setEditing(false) }}>
      <span className="eod-row-num">{truck.name.replace(/^truck\s*/i, '')}</span>
      <span className="eod-row-main">
        {down && (
          <span className="eod-down-tag">
            <span className="eod-down-tag-txt">Can't drive</span>
            <span className="eod-down-tag-why">{downText(down)}</span>
          </span>
        )}
        <span className="eod-row-status">{st ? statusLabel(st) : 'No EOD'}</span>
        <span className="eod-row-meta">
          {st ? <>{st.source === 'update' ? 'Updated by ' : ''}{st.by} · {timeLabel(st.at)}</> : 'No End of Day on record'}
        </span>
        {crewToday && crewLabel(crewToday) && <span className="eod-row-crew">In the truck: {crewLabel(crewToday)}</span>}
        {missing && <span className="eod-flags"><em className="eod-flag bad">No EOD from {missing.people.join(', ')}</em></span>}
        {st?.note && <span className="eod-row-comment">“{st.note}”</span>}
        {((rfresh && flags.length > 0) || (!rfresh && r)) && (
          <span className="eod-flags">
            {rfresh && flags.map(f => <em key={f.key} className={`eod-flag ${f.level}`}>{f.text}</em>)}
            {!rfresh && r && <em className={`eod-flag ${daysAgo(r.submitted_at) >= 2 ? 'warn' : 'muted'}`}>Last EOD {ageLabel(r.submitted_at)}</em>}
          </span>
        )}
      </span>
      {r && <span className="eod-row-gas"><GasMeter gas={r.gas} /><small>{r.gas === 'full' ? 'Full' : r.gas}</small></span>}
      {/* Photos stay on the row until the files are cleaned up (PHOTO_DAYS), not just while the report is fresh. */}
      {r && r.photos?.length > 0 && daysAgo(r.submitted_at) <= PHOTO_DAYS && (
        <span className="eod-thumbs" aria-hidden="true">
          {r.photos.map(p => <img key={p.slot} src={photoUrl(p.path)} alt="" loading="lazy" onError={e => { e.currentTarget.style.visibility = 'hidden' }} />)}
        </span>
      )}
      <span className="fl-chev" aria-hidden="true">›</span>
    </button>
  )
  return (
    <div className="eod">
      <div className="page-head">
        <div>
          {onSwitchTo ? <DayToggle active="eod" onSwitch={onSwitchTo} /> : <h2 className="page-title">End of Day</h2>}
          <p className="page-sub">
            {state.loading ? 'Loading...' : `${submitted} of ${running.length} trucks checked in${needsLook ? ` · ${needsLook} to look at` : ''}`}
            {!state.loading && downCount > 0 && <span className="eod-down-count"> · {downCount} can't drive</span>}
          </p>
        </div>
        <div className="eod-actions">
          {onReport && (
            <button className="btn btn-ghost eod-report-btn" onClick={onReport}>
              <FIcon name="alert" size={16} stroke={2.4} /> Report truck problem
            </button>
          )}
          <button className="btn btn-ghost eod-fuel-btn-open" onClick={() => setFuelLog({ truckId: null })}>
            <FIcon name="fuel" size={16} stroke={2.4} /> Log fuel
          </button>
          <button className="btn btn-primary eod-cta" onClick={() => setForm({ truckId: null })}>
            <FIcon name="plus" size={16} stroke={2.6} /> Submit End of Day
          </button>
        </div>
      </div>
      {state.missingTable ? (
        <div className="hq-empty"><strong>End of Day isn't set up yet.</strong><span>Run supabase/eod_tables.sql in the Supabase SQL editor.</span></div>
      ) : state.error ? (
        <div className="hq-empty">Couldn't load check-ins: {state.error.message} <button className="fl-link" onClick={load}>Try again</button></div>
      ) : (
        <>
          {(state.updatesError || state.partial) && (
            <p className="eod-partial-warn">Some statuses couldn't load and may be out of date. <button className="fl-link" onClick={load}>Try again</button></p>
          )}
          <div className="fl-filters">
            {FILTERS.map(f => (counts[f.key] > 0 || f.key === 'all') && (
              <button key={f.key} className={`fl-filter ${filter === f.key ? 'active' : ''} eod-f-${f.key}`} onClick={() => setFilter(f.key)}>
                {f.label}<span className="fl-filter-n">{counts[f.key]}</span>
              </button>
            ))}
          </div>

          {state.loading ? (
            <div className="hq-loading"><div className="loading-spinner" /></div>
          ) : (
            <div className="eod-list">
              {(filter === 'all' ? shown.filter(x => x.down || x.st) : shown).map(renderRow)}
              {filter === 'all' && noEod.length > 0 && (
                <button className="eod-none-toggle" onClick={() => setShowNone(v => !v)} aria-expanded={showNone}>
                  {noEod.length} truck{noEod.length === 1 ? '' : 's'} with no End of Day on record {showNone ? '▴' : '▾'}
                </button>
              )}
              {filter === 'all' && showNone && noEod.map(renderRow)}
            </div>
          )}
          <p className="lb-foot">A truck keeps its last status until a new End of Day{isManager ? ' or update' : ''} replaces it. Photos are kept {PHOTO_DAYS} days.</p>
        </>
      )}

      {open && (
        <div className="fl-panel-overlay" onClick={() => setOpenId(null)}>
          <aside className="fl-panel eod-panel" role="dialog" aria-modal="true" aria-label={open.truck.name} onClick={e => e.stopPropagation()}>
            <div className="fr-grab" aria-hidden="true" />
            <header className="fl-panel-head">
              <div>
                <h2 className="fl-panel-title">{open.truck.name}</h2>
                {open.down
                  ? <span className="eod-badge s-down">Can't drive</span>
                  : <span className={`eod-badge s-${statusClass(open.st)}`}>{open.st ? statusLabel(open.st) : 'No EOD'}</span>}
              </div>
              <button className="fl-icon-btn" onClick={() => setOpenId(null)} aria-label="Close"><FIcon name="x" size={18} /></button>
            </header>
            <div className="fl-panel-body">
              {open.down && (
                <div className="eod-down-box">
                  <strong>Marked "Can't drive" on the Fleet board. Don't send this truck out.</strong>
                  <ul>{open.down.map(i => <li key={i.id}>{i.name}{i.reported_at ? <span> · reported {timeLabel(i.reported_at)}</span> : null}</li>)}</ul>
                  <span>It clears here when the issue is marked fixed in Fleet.</span>
                </div>
              )}
              {open.st && (
                <div className="eod-status-card">
                  <b>{open.st.source === 'update' ? `Updated by ${open.st.by}` : `Last End of Day: ${open.st.by}`}</b>
                  <span>{timeLabel(open.st.at)}{!open.fresh && open.r ? (open.st.source === 'update' ? ` · last EOD ${ageLabel(open.r.submitted_at)}` : ` · ${ageLabel(open.r.submitted_at)}`) : ''}</span>
                  {open.st.note && <p>“{open.st.note}”</p>}
                </div>
              )}
              {(() => { const h = crewHistory(crew.filter(c => c.day !== denverToday()), open.truck.id, 7); return h.length ? (
                <div className="eod-crew-log"><b>Past crews</b>
                  {h.map(c => <span key={c.day}>{new Date(`${c.day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })} · {crewLabel(c)}</span>)}
                </div>) : null })()}
              {open.missing && <p className="eod-flag block bad">No End of Day yet for {new Date(`${open.missing.day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}. Crew was {open.missing.people.join(', ')}.</p>}
              {isManager && <EodCrew key={open.truck.id} truck={open.truck} rows={crew} onSaved={row => setCrew(cs => [row, ...cs.filter(c => !(c.day === row.day && c.truck_id === row.truck_id))])} />}
              {isManager && (editing ? (
                <StatusForm key={open.truck.id} truck={open.truck} st={open.st} missingTable={state.updatesMissing} onSaved={onStatusSaved} onCancel={() => setEditing(false)} />
              ) : (
                <button type="button" className="btn btn-ghost eod-update-open" onClick={() => setEditing(true)}>Update status (managers)</button>
              ))}
              {open.r ? (
                <>
                  <div className="eod-detail-meta">
                    <span><GasMeter gas={open.r.gas} /> {gasLabel(open.r.gas)}</span>
                    <span>From the End of Day: {open.r.submitted_by} · {timeLabel(open.r.submitted_at)}</span>
                  </div>
                  {open.r.gas_note && <p className="eod-note"><b>Not gassed:</b> {open.r.gas_note}</p>}
                  {reportFlags(open.r).filter(f => f.key !== 'gas').map(f => <p key={f.key} className={`eod-flag block ${f.level}`}>{f.text}</p>)}
                  {daysAgo(open.r.submitted_at) <= PHOTO_DAYS ? (
                    <div className="eod-gallery">
                      {open.r.photos.map(p => (
                        <button key={p.slot} className="eod-shot" onClick={() => setLightbox({ src: photoUrl(p.path), label: SLOT_LABEL[p.slot] })}>
                          <img src={photoUrl(p.path)} alt={SLOT_LABEL[p.slot]} loading="lazy"
                            onError={e => { e.currentTarget.replaceWith(Object.assign(document.createElement('span'), { className: 'eod-expired', textContent: 'Photo expired' })) }} />
                          <span>{SLOT_LABEL[p.slot]}</span>
                        </button>
                      ))}
                    </div>
                  ) : <p className="eod-note">Photos from this End of Day are gone (kept {PHOTO_DAYS} days).</p>}
                </>
              ) : !open.st && (
                <div className="fl-allclear">No End of Day on record for {open.truck.name}.</div>
              )}
              {history.length > 1 && (
                <div className="eod-history">
                  <h4>Recent history</h4>
                  <ul>{history.map(h => <li key={h.id}><b>{h.title}</b><span>{h.meta} · {timeLabel(h.at)}</span></li>)}</ul>
                </div>
              )}
            </div>
            <footer className="fl-panel-foot">
              <button className="btn-confirm fr-big" onClick={() => setForm({ truckId: open.truck.id })}>
                <FIcon name="plus" size={18} stroke={2.6} /> Submit EOD for {open.truck.name}
              </button>
            </footer>
          </aside>
        </div>
      )}

      {lightbox && (
        <div className="eod-lightbox" onClick={() => setLightbox(null)} role="dialog" aria-label={lightbox.label}>
          <img src={lightbox.src} alt={lightbox.label} />
          <span>{lightbox.label} · tap to close</span>
        </div>
      )}

      {form && (
        <EodForm trucks={trucks} downs={downs} presetTruckId={form.truckId} onClose={() => setForm(null)} onSubmitted={onSubmitted}
          toolReturns={Object.fromEntries(trucks.map(t => [t.id, toolReturnDue(sod, t.id, denverToday())]).filter(([, v]) => v))} />
      )}
      {fuelLog && (
        <EodFuelLog trucks={trucks} presetTruckId={fuelLog.truckId} onClose={() => setFuelLog(null)} onSaved={() => setFuelLog(null)} />
      )}
    </div>
  )
}
