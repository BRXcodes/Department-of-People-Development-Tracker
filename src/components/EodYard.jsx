import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  reportFlags, isFresh, isFreshStatus, matchesFilter, daysAgo, ageLabel,
  statusLabel, gasLabel, PHOTO_SLOTS, timeLabel, PHOTO_DAYS, downByTruck, downText, LOADS, DUMPS, missingForUpdate, buildUpdate,
  yardStatus, dumpRun, buildDumped, buildRestore, previousFact, morningBrief,
} from '../eodLogic'
import { loadYardStatus, insertStatusUpdate, photoUrl, cleanupOldPhotos } from '../eodData'
import { getMyName, setMyName } from '../fleetData'
import { uid } from '../store'
import { truckNumber, morningCheck } from '../fleetLogic'
import { denverToday } from '../dates'
import EodForm from './EodForm'
import FIcon from './FleetIcons'
import './Fleet.css'
import './Eod.css'
const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'down', label: "Can't drive" },
  { key: 'gas', label: 'Needs gas' },
  { key: 'photo', label: 'Photo flag' },
  { key: 'stale', label: 'Not checked in' },
  { key: 'mt', label: 'MT' },
  { key: 'partial', label: 'Partial' },
  ...DUMPS.map(d => ({ key: d.key, label: d.label })),
  { key: 'none', label: 'No EOD' },
]
const SLOT_LABEL = Object.fromEntries(PHOTO_SLOTS.map(s => [s.key, s.label]))
// Color follows the truck's current status (last EOD or manager update), however old.
const statusClass = st => (!st ? 'none' : st.load === 'mt' ? 'mt' : st.load === 'partial' ? 'partial' : st.dump)
const today = () => denverToday()
function GasMeter({ gas }) {
  return <span className={`eod-gauge sm ${gas === '1/4' || gas === '1/2' ? 'low' : ''}`} data-level={gas} title={gasLabel(gas)} aria-label={gasLabel(gas)}><i /><i /><i /><i /></span>
}
// Managers: one card with the trucks to hold back or check before anyone drives off.
const nameList = (rows, extra) => rows.map(r => `${r.truck.name}${extra(r) ? ` (${extra(r)})` : ''}`).join(', ')
function MorningCheckCard({ check }) {
  const lines = [
    check.down.length && { key: 'down', tone: 'bad', label: 'Do not send out', text: nameList(check.down, r => r.issues.join(', ')) },
    check.urgent.length && { key: 'urgent', tone: 'warn', label: 'Check first', text: nameList(check.urgent, r => r.issues.join(', ')) },
    check.lowGas.length && { key: 'gas', tone: '', label: 'Low gas', text: nameList(check.lowGas, r => gasLabel(r.gas)) },
    check.loaded.length && { key: 'loaded', tone: '', label: 'Returned loaded, dump first', text: nameList(check.loaded, () => '') },
    check.stale.length && { key: 'stale', tone: '', label: 'Open 30+ days', text: nameList(check.stale, () => '') },
  ].filter(Boolean)
  return (
    <section className="eod-brief" aria-label="Morning truck check">
      <div className="eod-brief-head" style={{ cursor: 'default' }}>
        <b>Morning truck check</b>
        <span>{check.clear ? 'All trucks road-ready' : ''}</span>
      </div>
      {lines.length > 0 && (
        <ul>{lines.map(l => (
          <li key={l.key}><div className={`eod-brief-item ${l.tone}`}><b>{l.label}:</b> {l.text}</div></li>
        ))}</ul>
      )}
    </section>
  )
}
// Managers: change a truck's load (and dump) with a comment, e.g. "SLC2 added their leftovers".
function StatusForm({ truck, st, initial, missingTable, onSaved, onCancel }) {
  const [f, setF] = useState({ load: initial?.load || st?.load || null, dump: initial ? null : st?.dump || null, note: '', name: getMyName() })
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
export default function EodYard({ trucks, tasks = [], onReport, isManager = false }) {
  const [state, setState] = useState({ loading: true, reports: [], updates: [] })
  const trucksRef = useRef(trucks)
  trucksRef.current = trucks
  const [editing, setEditing] = useState(false) // manager status form open
  const [preset, setPreset] = useState(null)   // e.g. { load: 'mt' } when "Dumped" needs a name first
  const [filter, setFilter] = useState('all')
  const [openId, setOpenId] = useState(null)
  const [form, setForm] = useState(null)       // { truckId } | null
  const formRef = useRef(null)
  formRef.current = form
  const [lightbox, setLightbox] = useState(null)
  const [showNone, setShowNone] = useState(false) // trucks with no EOD are folded into one row
  const [briefOpen, setBriefOpen] = useState(isManager)
  const [busyId, setBusyId] = useState(null)   // truck whose one-tap update is saving
  const [toast, setToast] = useState(null)     // { text, undo? }
  const toastTimer = useRef(null)
  const handledHash = useRef(false)

  const load = useCallback(async () => {
    const y = await loadYardStatus(trucksRef.current.map(t => t.id), PHOTO_DAYS + 1)
    setState({ loading: false, reports: y.reports, updates: y.updates, error: y.error, missingTable: y.missingTable, updatesMissing: y.updatesMissing, updatesError: y.updatesError, partial: y.partial })
  }, [])

  useEffect(() => {
    load()
    cleanupOldPhotos(today()).catch(() => {})
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    // Keep a phone left on the yard screen current: refresh every minute while visible and no form is open.
    const timer = setInterval(() => { if (document.visibilityState === 'visible' && !formRef.current) load() }, 60000)
    return () => { document.removeEventListener('visibilitychange', onVis); clearInterval(timer); clearTimeout(toastTimer.current) }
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
      return { truck: t, r, st, fresh, rfresh, flags: reportFlags(r), down: downs[t.id] || null }
    })
    .sort((a, b) => (b.down ? 1 : 0) - (a.down ? 1 : 0) || (b.fresh ? 1 : 0) - (a.fresh ? 1 : 0) || truckNumber(a.truck.name) - truckNumber(b.truck.name)), [trucks, latest, byTruck, downs])
  const counts = useMemo(() => Object.fromEntries(FILTERS.map(f => [f.key, rows.filter(x => matchesFilter(f.key, x.st, x.fresh, x.down, x.r)).length])), [rows])
  const shown = rows.filter(x => matchesFilter(filter, x.st, x.fresh, x.down, x.r))
  const downCount = rows.filter(x => x.down).length
  const running = rows.filter(x => !x.down)
  const submitted = running.filter(x => x.fresh).length
  const needsLook = running.filter(x => x.rfresh && x.flags.some(f => f.level !== 'muted')).length
  const run = useMemo(() => dumpRun(rows), [rows])
  const brief = useMemo(() => morningBrief(rows), [rows])
  // Managers: which trucks to hold back or look at first (fleet issues + last EOD + manager status updates).
  const check = useMemo(() => (isManager ? morningCheck(trucks, tasks || [], latest, Date.now(), byTruck) : null), [isManager, trucks, tasks, latest, byTruck])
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
    setEditing(false); setPreset(null)
  }
  function showToast(t) {
    clearTimeout(toastTimer.current)
    setToast(t)
    toastTimer.current = setTimeout(() => setToast(null), 6000)
  }
  // Saves a status update with the manager's remembered name. Returns the saved row or null.
  async function quickUpdate(truck, row, okText, undoRow) {
    setBusyId(truck.id)
    try {
      const saved = await insertStatusUpdate(row)
      setState(s => ({ ...s, updates: [saved, ...s.updates] }))
      showToast({ text: okText, undo: undoRow ? async () => {
        setToast(null)
        try { const u = await insertStatusUpdate(undoRow); setState(s => ({ ...s, updates: [u, ...s.updates] })) }
        catch (e) { showToast({ text: `Couldn't undo: ${e.message}` }) }
      } : null })
      return saved
    } catch (e) {
      showToast({ text: e.missingTable ? 'Status updates aren\'t set up yet (run supabase/eod_status_updates.sql).' : `Couldn't save: ${e.message}` })
      return null
    } finally { setBusyId(null) }
  }
  // One tap: the truck was dumped, so it is MT now.
  function markDumped(row) {
    const name = getMyName().trim()
    if (!name) { setOpenId(row.truck.id); setPreset({ load: 'mt' }); setEditing(true); return }
    if (state.updatesError) { showToast({ text: "Couldn't load the latest status updates, so Dumped is off. Try again." }); return }
    if (busyId || state.updatesMissing) { if (state.updatesMissing) showToast({ text: 'Status updates aren\'t set up yet (run supabase/eod_status_updates.sql).' }); return }
    const prev = { load: row.st.load, dump: row.st.dump }
    quickUpdate(row.truck, buildDumped(row.truck, name, uid(), statusLabel(row.st)), `${row.truck.name} dumped`, buildRestore(row.truck, prev, name, uid(), `Undid Dumped`))
  }
  // Managers: wrong-truck EOD. Puts the truck back to what it was before its last fact, with a newer update.
  function undoLastEod(row) {
    const prev = previousFact(state.reports, state.updates, row.truck.id)
    if (!prev || busyId) return
    const name = (getMyName() || window.prompt('Your name?') || '').trim()
    if (!name) return
    setMyName(name)
    if (!window.confirm(`Undo the last End of Day for ${row.truck.name}? It goes back to ${statusLabel(prev)}.`)) return
    quickUpdate(row.truck, buildRestore(row.truck, prev, name, uid(), `Undid End of Day from ${row.st.by}`), `${row.truck.name} put back to ${statusLabel(prev)}`, null)
  }
  const noEod = shown.filter(x => !x.down && !x.st) // never had an End of Day or an update
  const renderRow = row => { const { truck, r, st, rfresh, flags, down } = row; return down ? (
    <button key={truck.id} className="eod-row s-down" onClick={() => { setOpenId(truck.id); setEditing(false) }}>
      <span className="eod-row-num">{truck.name.replace(/^truck\s*/i, '')}</span>
      <span className="eod-row-main">
        <span className="eod-row-status"><FIcon name="stop" size={17} stroke={2.6} /> Can't drive</span>
        <span className="eod-row-meta"><b>Don't send this truck out.</b> {downText(down)}</span>
      </span>
      <span className="fl-chev" aria-hidden="true">›</span>
    </button>
  ) : (
    <div key={truck.id} className="eod-row-wrap">
    <button className={`eod-row s-${statusClass(st)}`} onClick={() => { setOpenId(truck.id); setEditing(false) }}>
      <span className="eod-row-num">{truck.name.replace(/^truck\s*/i, '')}</span>
      <span className="eod-row-main">
        <span className="eod-row-status">{st ? statusLabel(st) : 'No EOD'}</span>
        <span className="eod-row-meta">
          {st ? <>{st.source === 'update' ? 'Updated by ' : ''}{st.by} · {timeLabel(st.at)}</> : 'No End of Day on record'}
        </span>
        {st?.note && <span className="eod-row-comment">“{st.note}”</span>}
        {((rfresh && flags.length > 0) || (!rfresh && r)) && (
          <span className="eod-flags">
            {rfresh && flags.map(f => <em key={f.key} className={`eod-flag ${f.level}`}>{f.text}</em>)}
            {!rfresh && r && <em className={`eod-flag ${daysAgo(r.submitted_at) >= 2 ? 'warn' : 'muted'}`}>Last EOD {ageLabel(r.submitted_at)}</em>}
          </span>
        )}
      </span>
      {rfresh && r && <span className="eod-row-gas"><GasMeter gas={r.gas} /><small>{r.gas === 'full' ? 'Full' : r.gas}</small></span>}
      {rfresh && r && (
        <span className="eod-thumbs" aria-hidden="true">
          {r.photos.map(p => <img key={p.slot} src={photoUrl(p.path)} alt="" loading="lazy" onError={e => { e.currentTarget.style.visibility = 'hidden' }} />)}
        </span>
      )}
      <span className="fl-chev" aria-hidden="true">›</span>
    </button>
    {isManager && st && st.load !== 'mt' && (
      <button type="button" className="eod-dumped-btn" disabled={busyId === truck.id || !!state.updatesError} onClick={() => markDumped(row)}>
        {busyId === truck.id ? 'Saving...' : `Dumped ✓ (${statusLabel(st)})`}
      </button>
    )}
    </div>
  ) }
  return (
    <div className="eod">
      <div className="page-head">
        <div>
          <h2 className="page-title">End of Day</h2>
          <p className="page-sub">
            {state.loading ? 'Loading...' : `${submitted} of ${running.length} trucks checked in${needsLook ? ` · ${needsLook} to look at` : ''}`}
            {!state.loading && downCount > 0 && <span className="eod-down-count"> · {downCount} can't drive</span>}
          </p>
        </div>
        <div className="eod-actions">
          <button className="btn btn-primary eod-cta" onClick={() => setForm({ truckId: null })}>
            <FIcon name="plus" size={16} stroke={2.6} /> Submit End of Day
          </button>
          {onReport && (
            <button className="btn btn-ghost eod-report-btn" onClick={onReport}>
              <FIcon name="alert" size={16} stroke={2.4} /> Report truck problem
            </button>
          )}
        </div>
      </div>

      {state.missingTable ? (
        <div className="hq-empty"><strong>End of Day isn't set up yet.</strong><span>Run supabase/eod_tables.sql in the Supabase SQL editor.</span></div>
      ) : state.error ? (
        <div className="hq-empty">Couldn't load check-ins: {state.error.message} <button className="fl-link" onClick={load}>Try again</button></div>
      ) : (
        <>
          {!state.loading && check && <MorningCheckCard check={check} />}
          {!state.loading && (
            <section className="eod-brief" aria-label="Morning brief">
              <button className="eod-brief-head" onClick={() => setBriefOpen(v => !v)} aria-expanded={briefOpen}>
                <b>Morning brief</b>
                <span>{brief.length ? `${brief.length} thing${brief.length === 1 ? '' : 's'} to check` : 'All clear'} {briefOpen ? '▴' : '▾'}</span>
              </button>
              {briefOpen && brief.length > 0 && (
                <ul>{brief.map(i => (
                  <li key={i.key}><button className={`eod-brief-item ${i.tone}`} onClick={() => setFilter(i.filter)}>{i.text}</button></li>
                ))}</ul>
              )}
            </section>
          )}
          {!state.loading && run.length > 0 && (
            <section className="eod-run" aria-label="Dump run">
              <h3>Dump run</h3>
              {run.map(o => (
                <button key={o.key} className={`eod-run-line s-${o.key}`} onClick={() => setFilter(o.key)}>
                  <b>{o.label}</b>: {o.trucks.length} truck{o.trucks.length === 1 ? '' : 's'} ({o.trucks.join(', ')}). {[o.full && `${o.full} full`, o.partial && `${o.partial} partial`].filter(Boolean).join(', ')}
                </button>
              ))}
            </section>
          )}
          {state.updatesError && (
            <p className="eod-partial-warn">Couldn't load the latest status updates. Statuses may be out of date and Dumped is off. <button className="fl-link" onClick={load}>Try again</button></p>
          )}
          {state.partial && (
            <p className="eod-partial-warn">Some older statuses couldn't load. <button className="fl-link" onClick={load}>Try again</button></p>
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
        <div className="fl-panel-overlay" onClick={() => { setOpenId(null); setPreset(null) }}>
          <aside className="fl-panel eod-panel" role="dialog" aria-modal="true" aria-label={open.truck.name} onClick={e => e.stopPropagation()}>
            <div className="fr-grab" aria-hidden="true" />
            <header className="fl-panel-head">
              <div>
                <h2 className="fl-panel-title">{open.truck.name}</h2>
                {open.down
                  ? <span className="eod-badge s-down">Can't drive</span>
                  : <span className={`eod-badge s-${statusClass(open.st)}`}>{open.st ? statusLabel(open.st) : 'No EOD'}</span>}
              </div>
              <button className="fl-icon-btn" onClick={() => { setOpenId(null); setPreset(null) }} aria-label="Close"><FIcon name="x" size={18} /></button>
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
              {isManager && (editing ? (
                <StatusForm key={open.truck.id} truck={open.truck} st={open.st} initial={preset} missingTable={state.updatesMissing} onSaved={onStatusSaved} onCancel={() => { setEditing(false); setPreset(null) }} />
              ) : (
                <button type="button" className="btn btn-ghost eod-update-open" onClick={() => setEditing(true)}>Update status (managers)</button>
              ))}
              {isManager && !editing && open.st?.source === 'eod' && previousFact(state.reports, state.updates, open.truck.id) && (
                <button type="button" className="btn btn-ghost eod-update-open" disabled={busyId === open.truck.id} onClick={() => undoLastEod(open)}>Undo last EOD (wrong truck)</button>
              )}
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

      {toast && (
        <div className="eod-toast" role="status">
          <span>{toast.text}</span>
          {toast.undo && <button onClick={toast.undo}>Undo</button>}
        </div>
      )}

      {form && (
        <EodForm trucks={trucks} downs={downs} presetTruckId={form.truckId} onClose={() => setForm(null)} onSubmitted={onSubmitted} />
      )}
    </div>
  )
}
