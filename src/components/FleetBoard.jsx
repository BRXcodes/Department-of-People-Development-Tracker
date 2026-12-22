import React, { useEffect, useMemo, useRef, useState } from 'react'
import { buildFleet, summarize, inferCategory, CATEGORY, PRIORITY_LABEL, daysOpen, ageLabel, STALE_DAYS, truckNumber, effectivePriority, fixStats, parseCost, stripFixedLines } from '../fleetLogic'
import { updateIssue, deleteIssue, resolveIssue, addRepairNote, hasFleetColumns, hasRepairColumns, fetchMaintenanceToday, getMyName, setMyName } from '../fleetData'
import { useFleetSync } from '../fleetSync'
import FleetReport from './FleetReport'
import { loadYardStatus } from '../eodData'
import { isFresh, isFreshStatus, statusLabel } from '../eodLogic'
import FIcon from './FleetIcons'
import './Fleet.css'

const FILTERS = [
  { key: 'all', label: 'All trucks' },
  { key: 'down', label: "Can't drive" },
  { key: 'urgent', label: 'Urgent' },
  { key: 'attention', label: 'Needs work' },
  { key: 'ok', label: 'All clear' },
]

const fmtDate = iso => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '')

export default function FleetBoard({ trucks, tasks, isManager, setTasks, onEdit }) {
  const [filter, setFilter] = useState('all')
  const [openTruckId, setOpenTruckId] = useState(null)
  const [report, setReport] = useState(null)          // { truckId } | null
  const [toast, setToast] = useState(null)            // { text, undo? }
  const [fixing, setFixing] = useState(() => new Set()) // ids mid-animation
  const [showFixed, setShowFixed] = useState(false)
  const [menuId, setMenuId] = useState(null)
  const [myName, setName] = useState(getMyName())
  const [editingName, setEditingName] = useState(false)
  const [colsReady, setColsReady] = useState(true)
  const toastTimer = useRef(null)
  const [noteFor, setNoteFor] = useState(null)        // issue being given a repair note
  const [noteText, setNoteText] = useState('')
  const [costText, setCostText] = useState('')
  const [noteBusy, setNoteBusy] = useState(false)
  const [repairCols, setRepairCols] = useState(true)
  const [maint, setMaint] = useState(null)           // names on Truck Maintenance today
  const truckIds = useMemo(() => trucks.map(t => t.id), [trucks])
  useFleetSync(truckIds, setTasks)
  useEffect(() => { hasRepairColumns().then(setRepairCols) }, [])
  useEffect(() => { fetchMaintenanceToday().then(setMaint).catch(() => {}) }, [])

  useEffect(() => { hasFleetColumns().then(setColsReady) }, [])
  const [eod, setEod] = useState({})
  useEffect(() => {
    let live = true
    loadYardStatus(truckIds, 2).then(y => { if (live) setEod(y.byTruck || {}) }).catch(() => {})
    return () => { live = false }
  }, [truckIds])
  useEffect(() => {
    const sync = () => setName(getMyName())
    window.addEventListener('tm-fleet-name', sync)
    return () => window.removeEventListener('tm-fleet-name', sync)
  }, [])

  const fleet = useMemo(() => buildFleet(trucks, tasks), [trucks, tasks])
  const sum = useMemo(() => summarize(fleet), [fleet])
  const shown = fleet.filter(r =>
    filter === 'all' ? true : filter === 'down' ? r.status.down : r.status.level === filter)
  const current = fleet.find(r => r.truck.id === openTruckId) || null
  const stats = useMemo(() => (current ? fixStats(current.fixed) : null), [current])

  // Deep link: #truck=17 opens Truck 17.
  useEffect(() => {
    const m = window.location.hash.match(/truck=(\d+)/)
    if (!m) return
    const t = trucks.find(x => truckNumber(x.name) === Number(m[1]))
    if (t) setOpenTruckId(t.id)
  }, [trucks])

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape' && !report) { setOpenTruckId(null); setMenuId(null) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [report])

  function showToast(t) {
    clearTimeout(toastTimer.current)
    setToast(t)
    toastTimer.current = setTimeout(() => setToast(null), t.undo ? 8000 : 3500)
  }

  function patch(id, fields) { setTasks(prev => prev.map(t => (t.id === id ? { ...t, ...fields } : t))) }

  async function fix(issue, truckName) {
    setFixing(s => new Set(s).add(issue.id))
    const fields = { resolved_at: new Date().toISOString(), resolved_by: getMyName() || null }
    await new Promise(r => setTimeout(r, 320)) // let the check animation land
    patch(issue.id, fields)
    setFixing(s => { const n = new Set(s); n.delete(issue.id); return n })
    try {
      await resolveIssue(issue, { by: fields.resolved_by })
      showToast({ text: `Fixed: ${issue.name} on ${truckName}`, undo: () => reopen({ ...issue, ...fields }, true), action: { label: 'Add note', run: () => openNote(issue) } })
    } catch (e) {
      patch(issue.id, { resolved_at: null, resolved_by: null })
      showToast({ text: `Couldn't save: ${e.message}` })
    }
  }

  function openNote(issue) { setNoteText(''); setCostText(''); setNoteFor(issue) }

  async function saveNote(e) {
    e.preventDefault()
    const cost = parseCost(costText)
    if (Number.isNaN(cost)) { showToast({ text: 'Cost must be a number' }); return }
    if (!noteText.trim() && cost == null) { setNoteFor(null); return }
    setNoteBusy(true)
    try {
      const latest = tasks.find(t => t.id === noteFor.id) || noteFor
      const fields = await addRepairNote(latest, noteText, cost)
      patch(noteFor.id, fields)
      setNoteFor(null)
      showToast({ text: 'Repair note saved' })
    } catch (err) { showToast({ text: `Couldn't save: ${err.message}` }) } finally { setNoteBusy(false) }
  }

  async function reopen(issue, fromUndo = false) {
    const cur = tasks.find(t => t.id === issue.id) || issue
    const fields = { resolved_at: null, resolved_by: null }
    if (repairCols) { fields.resolution_note = null; fields.cost = null }
    else if (cur.description && /^Fixed:/m.test(cur.description)) fields.description = stripFixedLines(cur.description)
    const was = { resolved_at: cur.resolved_at, resolved_by: cur.resolved_by, resolution_note: cur.resolution_note, cost: cur.cost, description: cur.description }
    patch(issue.id, fields)
    try {
      await updateIssue(issue.id, fields)
      showToast({ text: fromUndo ? 'Undone' : `Reopened: ${issue.name}` })
    } catch (e) {
      patch(issue.id, was)
      showToast({ text: `Couldn't save: ${e.message}` })
    }
  }

  async function remove(issue) {
    setMenuId(null)
    if (!window.confirm(`Delete "${issue.name}"? This can't be undone.`)) return
    try {
      await deleteIssue(issue.id)
      setTasks(prev => prev.filter(t => t.id !== issue.id))
      showToast({ text: 'Deleted' })
    } catch (e) { showToast({ text: `Couldn't delete: ${e.message}` }) }
  }

  function copyLink(truck) {
    const url = `${window.location.origin}${window.location.pathname}#truck=${truckNumber(truck.name)}`
    // Phones block the clipboard on plain-http addresses (like a local test server): show the link instead.
    if (!navigator.clipboard) { window.prompt('Copy this link:', url); return }
    navigator.clipboard.writeText(url).then(
      () => showToast({ text: `Link copied. Save it on a phone to report ${truck.name} in two taps.` }),
      () => window.prompt('Copy this link:', url),
    )
  }

  function saveName(e) {
    e.preventDefault()
    setName(setMyName(myName))
    setEditingName(false)
  }

  function openTruck(id) {
    setOpenTruckId(id)
    setShowFixed(false)
    setMenuId(null)
  }

  return (
    <div className="fleet">
      <div className="page-head">
        <div>
          <h2 className="page-title">Trucks</h2>
          <p className="page-sub">
            {sum.open === 0 ? 'Every truck is road-ready.' : `${sum.open} open issue${sum.open === 1 ? '' : 's'} · ${sum.ok} of ${fleet.length} trucks all clear`}
          </p>
        </div>
        <div className="fl-me">
          {editingName ? (
            <form onSubmit={saveName} className="fl-me-form">
              <input className="field-input" autoFocus value={myName} onChange={e => setName(e.target.value)} placeholder="Your name" onBlur={saveName} />
            </form>
          ) : (
            <button className="fl-me-btn" onClick={() => setEditingName(true)} title="Your name is saved on this device and stamped on reports and fixes">
              <FIcon name="user" size={15} /> {myName ? `You: ${myName}` : 'Add your name'}
            </button>
          )}
        </div>
      </div>

      {maint && maint.length > 0 && (
        <p className="fl-maint"><FIcon name="user" size={14} /> On trucks today: {maint.join(', ')}</p>
      )}

      {!colsReady && isManager && (
        <div className="hq-banner">Run <code>supabase/fleet_columns.sql</code> in Supabase to turn on duplicate merging, "can't drive", and who reported or fixed each issue.</div>
      )}

      <div className="fl-filters" role="tablist">
        {FILTERS.map(f => {
          const n = f.key === 'all' ? fleet.length : f.key === 'down' ? sum.down : sum[f.key]
          return (
            <button key={f.key} role="tab" aria-selected={filter === f.key}
              className={`fl-filter f-${f.key} ${filter === f.key ? 'active' : ''}`} onClick={() => setFilter(f.key)}>
              {f.label}<span className="fl-filter-n">{n}</span>
            </button>
          )
        })}
      </div>

      {fleet.length === 0 ? (
        <div className="hq-empty">No trucks yet. {isManager ? 'Use "Trucks" in the top bar to add them.' : ''}</div>
      ) : shown.length === 0 ? (
        <div className="hq-empty">No trucks match. <button className="fl-link" onClick={() => setFilter('all')}>Show all</button></div>
      ) : (
        <div className="fl-grid">
          {shown.map(r => {
            const lvl = r.status.down ? 'down' : r.status.level
            return (
              <button key={r.truck.id} className={`fl-tile l-${lvl} ${openTruckId === r.truck.id ? 'selected' : ''}`} onClick={() => openTruck(r.truck.id)}>
                <span className="fl-tile-top">
                  <span className="fl-tile-name">{r.truck.name}</span>
                  <span className="fl-tile-icon">
                    <FIcon name={lvl === 'ok' ? 'check' : lvl === 'down' ? 'stop' : 'alert'} size={16} stroke={2.4} />
                  </span>
                </span>
                {lvl === 'ok' ? (
                  <span className="fl-tile-clear">All clear</span>
                ) : (
                  <>
                    <span className="fl-tile-count">
                      <b>{r.open.length}</b> open
                      {r.status.down ? <em className="fl-pill down">Can't drive</em> : <em className={`fl-pill p-${r.status.worst}`}>{PRIORITY_LABEL[r.status.worst]}</em>}
                    </span>
                    <span className="fl-tile-issues">
                      {r.open.slice(0, 2).map(i => <span key={i.id}>{i.name}</span>)}
                      {r.open.length > 2 && <span className="fl-more">+{r.open.length - 2} more</span>}
                    </span>
                  </>
                )}
                {isFreshStatus(eod[r.truck.id]) && (
                  <span className="fl-tile-eod">Yard: {statusLabel(eod[r.truck.id])}{isFresh(eod[r.truck.id].report) ? ` · ${eod[r.truck.id].report.gas === 'full' ? 'full gas' : `${eod[r.truck.id].report.gas} gas`}` : ''}</span>
                )}
                <span className="fl-chev" aria-hidden="true">›</span>
              </button>
            )
          })}
        </div>
      )}

      <button className="fl-fab" onClick={() => setReport({ truckId: null })} aria-label="Report a problem">
        <FIcon name="plus" size={22} stroke={2.6} /> Report
      </button>

      {/* ---------- Truck panel ---------- */}
      {current && (
        <div className="fl-panel-overlay" onClick={() => setOpenTruckId(null)}>
          <aside className="fl-panel" role="dialog" aria-modal="true" aria-label={current.truck.name} onClick={e => { e.stopPropagation(); setMenuId(null) }}>
            <div className="fr-grab" aria-hidden="true" />
            <header className="fl-panel-head">
              <div>
                <h2 className="fl-panel-title">{current.truck.name}</h2>
                <span className={`fl-panel-status l-${current.status.down ? 'down' : current.status.level}`}>
                  {current.open.length === 0 ? 'All clear' : `${current.open.length} open${current.status.down ? " · can't drive" : ` · worst: ${PRIORITY_LABEL[current.status.worst]}`}`}
                </span>
              </div>
              <div className="fl-panel-head-btns">
                <button className="fl-icon-btn" onClick={() => copyLink(current.truck)} title="Copy a link straight to this truck"><FIcon name="link" size={17} /></button>
                <button className="fl-icon-btn" onClick={() => setOpenTruckId(null)} aria-label="Close"><FIcon name="x" size={18} /></button>
              </div>
            </header>

            <div className="fl-panel-body">
              {current.open.length === 0 ? (
                <div className="fl-allclear">
                  <span className="fl-allclear-check"><FIcon name="check" size={26} stroke={3} /></span>
                  Nothing wrong with {current.truck.name}.
                </div>
              ) : (
                <ul className="fl-issues">
                  {current.open.map(i => {
                    const cat = CATEGORY[inferCategory(i)]
                    const age = daysOpen(i)
                    const isFixing = fixing.has(i.id)
                    const eff = effectivePriority(i)
                    return (
                      <li key={i.id} className={`fl-issue ${isFixing ? 'fixing' : ''}`}>
                        <button className="fl-fix" onClick={() => fix(i, current.truck.name)} disabled={isFixing} aria-label={`Mark ${i.name} fixed`} title="Mark fixed">
                          <FIcon name="check" size={20} stroke={3} />
                        </button>
                        <div className="fl-issue-main">
                          <div className="fl-issue-top">
                            <span className="fl-issue-cat" title={cat.label}><FIcon name={cat.icon} size={15} /></span>
                            <span className="fl-issue-name">{i.name}</span>
                            {i.down ? <em className="fl-pill down">Can't drive</em> : <em className={`fl-pill p-${eff.priority}`}>{PRIORITY_LABEL[eff.priority]}</em>}
                          </div>
                          {eff.reason && !i.down && <p className="fl-issue-reason">{eff.reason}</p>}
                          {i.description && <p className="fl-issue-notes">{i.description}</p>}
                          <p className="fl-issue-meta">
                            {age != null && <span className={age >= STALE_DAYS ? 'stale' : ''}>Open {ageLabel(age)}</span>}
                            {(i.report_count || 1) > 1 && <span>Reported {i.report_count}×</span>}
                            {i.reported_by && <span>by {i.reported_by}</span>}
                          </p>
                        </div>
                        {isManager && (
                          <div className="fl-menu-wrap" onClick={e => e.stopPropagation()}>
                            <button className="fl-icon-btn sm" onClick={() => setMenuId(menuId === i.id ? null : i.id)} aria-label="More actions"><FIcon name="more" size={16} /></button>
                            {menuId === i.id && (
                              <div className="fl-menu" role="menu">
                                <button role="menuitem" onClick={() => { setMenuId(null); onEdit(i) }}>Edit</button>
                                <button role="menuitem" className="danger" onClick={() => remove(i)}>Delete</button>
                              </div>
                            )}
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}

              {current.fixed.length > 0 && (
                <div className="fl-fixed">
                  <button className="fl-fixed-toggle" onClick={() => setShowFixed(v => !v)} aria-expanded={showFixed}>
                    <span className={`fl-caret ${showFixed ? 'open' : ''}`}>›</span> Fixed ({current.fixed.length})
                  </button>
                  {showFixed && (
                    <ul className="fl-fixed-list">
                      {current.fixed.map(i => (
                        <li key={i.id}>
                          <span className="fl-fixed-name">{i.name}</span>
                          <span className="fl-fixed-meta">{fmtDate(i.resolved_at)}{i.resolved_by ? ` · ${i.resolved_by}` : ''}{i.cost != null && i.cost !== '' ? ` · $${Number(i.cost)}` : ''}</span>
                          <button className="fl-link" onClick={() => reopen(i)}>Not fixed?</button>
                          {i.resolution_note && <span className="fl-fixed-note">{i.resolution_note}</span>}
                          {isManager && !i.resolution_note && <button className="fl-link fl-fixed-add" onClick={() => openNote(i)}>Add note</button>}
                        </li>
                      ))}
                      {stats && stats.count > 0 && (
                        <li className="fl-fixed-stats">
                          {stats.count} fix{stats.count === 1 ? '' : 'es'} in the last 90 days{stats.avgDays != null ? `, avg ${stats.avgDays} day${stats.avgDays === 1 ? '' : 's'} to fix` : ''}
                          {stats.repeats.length > 0 && <b> · keeps coming back: {stats.repeats.map(c => CATEGORY[c].label).join(', ')}</b>}
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <footer className="fl-panel-foot">
              <button className="btn-confirm fr-big" onClick={() => setReport({ truckId: current.truck.id })}>
                <FIcon name="plus" size={18} stroke={2.6} /> Report a problem
              </button>
            </footer>
          </aside>
        </div>
      )}

      {report && (
        <FleetReport
          trucks={trucks}
          tasks={tasks}
          presetTruckId={report.truckId}
          setTasks={setTasks}
          onClose={() => { setReport(null); setName(getMyName()) }}
        />
      )}

      {noteFor && (
        <div className="fr-overlay" onClick={() => setNoteFor(null)}>
          <form className="fr-sheet fl-note" role="dialog" aria-modal="true" aria-label="Repair note" onClick={e => e.stopPropagation()} onSubmit={saveNote}>
            <h2 className="fr-title">What was done?</h2>
            <p className="fl-note-sub">{noteFor.name}</p>
            <input className="field-input" autoFocus value={noteText} onChange={e => setNoteText(e.target.value)} placeholder="e.g. Pads and rotors at Les Schwab" />
            <input className="field-input" inputMode="decimal" value={costText} onChange={e => setCostText(e.target.value)} placeholder="Cost in dollars (optional)" />
            {!repairCols && <p className="fr-warn">Saved in the issue notes until supabase/fleet_repairs.sql is run.</p>}
            <div className="fr-done-actions">
              <button type="button" className="fr-secondary" onClick={() => setNoteFor(null)}>Skip</button>
              <button className="btn-confirm fr-big" disabled={noteBusy}>Save note</button>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div className="fl-toast" role="status">
          <span>{toast.text}</span>
          {toast.action && <button onClick={() => { const a = toast.action.run; setToast(null); a() }}>{toast.action.label}</button>}
          {toast.undo && <button onClick={() => { const u = toast.undo; setToast(null); u() }}>Undo</button>}
        </div>
      )}
    </div>
  )
}
