import React, { useState, useEffect, useRef } from 'react'
import { CLIP_TYPES, CLIP_LIMIT, clipColor, clipStatusLabel, clipLabel, clipCounts, clipMax, findDuplicate } from '../dayOpsRules'
import { ERR_TEXT } from '../dayOpsStore'
import { archiveOrAsk } from '../backupData'
import { supabase } from '../supabase'
import { denverToday } from '../dates'
import { activeRows, softRemove, softDeleteOn, confirmPermanent } from '../softDelete'
import RemovedPeople from './RemovedPeople'
import { uid } from '../store'
import './Safety.css'

// Clip types, limits, colors and labels come from dayOpsRules.js (shared with the Day Planner).
// 3 of the SAME type = termination.
const TERMINATION_COUNT = CLIP_LIMIT
const getStatusColor = clipColor
const getStatusLabel = clipStatusLabel
export default function Safety({ isManager }) {
  const [employees, setEmployees] = useState([])
  const [incidents, setIncidents] = useState([])
  const [loading, setLoading] = useState(true)
  const [addModal, setAddModal] = useState(false)
  const [logModal, setLogModal] = useState(null) // employee id
  const [addName, setAddName] = useState('')
  const [clipType, setClipType] = useState('seatbelt')
  const [clipNote, setClipNote] = useState('')
  const [clipDate, setClipDate] = useState(() => denverToday())
  const [filterStatus, setFilterStatus] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [expandedId, setExpandedId] = useState(null)
  const [err, setErr] = useState(null)
  const [removeTarget, setRemoveTarget] = useState(null)
  const [removing, setRemoving] = useState(false)
  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)

  useEffect(() => {
    loadSafety()
  }, [])

  async function loadSafety() {
    setLoading(true)
    const [
      { data: empData, error: empErr },
      { data: incData, error: incErr },
    ] = await Promise.all([
      activeRows('safety_members', f => { const q = supabase.from('safety_members').select('*'); return (f ? q.is('removed_at', null) : q).order('name') }),
      supabase.from('safety_incidents').select('*').order('created_at', { ascending: false }),
    ])
    if (empErr) console.error(empErr)
    if (incErr) console.error(incErr)
    setErr(empErr || incErr ? "Couldn't load the safety board. Check your connection and try again." : null)
    setEmployees(empData || [])
    setIncidents(incData || [])
    setLoading(false)
  }

  async function addEmployee(e) {
    e.preventDefault()
    const name = addName.trim()
    if (!name) return
    if (findDuplicate(name, employees)) { setErr(`${name} is already on the list`); return }
    const id = uid()
    const { error } = await supabase.from('safety_members').insert({ id, name })
    if (error) { console.error(error); setErr(ERR_TEXT); return }
    setErr(null)
    setEmployees(prev => [...prev, { id, name }].sort((a, b) => a.name.localeCompare(b.name)))
    setAddName('')
    setAddModal(false)
  }

  // Asks first (removeTarget), saves a backup, then deletes. Soft remove: clips are kept and can be restored (a real delete only if removed_at is missing).
  async function removeEmployee() {
    const emp = removeTarget
    if (!emp || removing) return
    setRemoving(true)
    const mine = incidents.filter(i => i.employee_id === emp.id)
    const okToDelete = await archiveOrAsk('safety_member', emp.name, { member: { id: emp.id, name: emp.name }, incidents: mine })
    if (!okToDelete) { setRemoving(false); return }
    const { error, cancelled } = await softRemove(supabase, 'safety_members', [emp.id], undefined, confirmPermanent(emp.name))
    setRemoving(false)
    if (cancelled) { setRemoveTarget(null); return }
    if (error) { console.error(error); setErr(ERR_TEXT); setRemoveTarget(null); return }
    setErr(null)
    setEmployees(prev => prev.filter(e => e.id !== emp.id))
    setIncidents(prev => prev.filter(i => i.employee_id !== emp.id))
    setRemoveTarget(null)
  }
  async function logClip(e) {
    e.preventDefault()
    if (!logModal) return
    const id = uid()
    const { error } = await supabase.from('safety_incidents').insert({
      id,
      employee_id: logModal,
      type: clipType,
      note: clipNote.trim() || null,
      date: clipDate,
    })
    if (error) { console.error(error); setErr(ERR_TEXT); return }
    setErr(null)
    setIncidents(prev => [{ id, employee_id: logModal, type: clipType, note: clipNote.trim() || null, date: clipDate, created_at: new Date().toISOString() }, ...prev])
    setLogModal(null)
    setClipType('seatbelt')
    setClipNote('')
    setClipDate(denverToday())
  }

  // Deletes now, offers Undo for 5 seconds (undo puts the same row back).
  async function removeIncident(inc) {
    const { error } = await supabase.from('safety_incidents').delete().eq('id', inc.id)
    if (error) { console.error(error); setErr(ERR_TEXT); return }
    setErr(null)
    setIncidents(prev => prev.filter(i => i.id !== inc.id))
    clearTimeout(toastTimer.current)
    setToast({ text: 'Clip removed', undo: async () => {
      const { error: e2 } = await supabase.from('safety_incidents').insert({ id: inc.id, employee_id: inc.employee_id, type: inc.type, note: inc.note, date: inc.date })
      if (e2) { console.error(e2); setErr("Couldn't undo. Log the clip again."); return }
      setIncidents(prev => [inc, ...prev])
    } })
    toastTimer.current = setTimeout(() => setToast(null), 5000)
  }
  // Count of each clip type for an employee, e.g. { seatbelt: 2, distracted: 0, backing: 1 }
  const getCounts = employeeId => clipCounts(incidents.filter(i => i.employee_id === employeeId))
  const getMaxCount = employeeId => clipMax(incidents.filter(i => i.employee_id === employeeId))
  const filteredEmployees = employees
    .map(emp => ({ ...emp, counts: getCounts(emp.id), maxCount: getMaxCount(emp.id) }))
    .filter(emp => {
      if (filterStatus === 'green') return emp.maxCount <= TERMINATION_COUNT - 2
      if (filterStatus === 'yellow') return emp.maxCount === TERMINATION_COUNT - 1
      if (filterStatus === 'red') return emp.maxCount >= TERMINATION_COUNT
      return true
    })
    .filter(emp => emp.name.toLowerCase().includes(searchQuery.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name))

  const stats = {
    total: employees.length,
    green: employees.filter(e => getMaxCount(e.id) <= TERMINATION_COUNT - 2).length,
    yellow: employees.filter(e => getMaxCount(e.id) === TERMINATION_COUNT - 1).length,
    red: employees.filter(e => getMaxCount(e.id) >= TERMINATION_COUNT).length,
  }

  if (loading) {
    return <div className="safety-loading"><div className="loading-spinner" /><p>Loading safety board...</p></div>
  }

  return (
    <div className="safety">
      <div className="safety-header-row">
        <div>
          <h2 className="safety-title">Fleet &amp; Safety</h2>
          <p className="safety-subtitle">{stats.total} drivers · 3 of the same clip = termination</p>
        </div>
        {isManager && (
          <button className="btn btn-primary" onClick={() => setAddModal(true)}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            Add Driver
          </button>
        )}
      </div>

      {/* Stats cards */}
      <div className="safety-stats">
        <button type="button" className="saf-stat green" aria-pressed={filterStatus === 'green'} onClick={() => setFilterStatus(f => f === 'green' ? 'all' : 'green')}>
          <span className="saf-stat-num">{stats.green}</span>
          <span className="saf-stat-label">Good Standing</span>
          <span className="saf-stat-range">0-1 of any type</span>
        </button>
        <button type="button" className="saf-stat yellow" aria-pressed={filterStatus === 'yellow'} onClick={() => setFilterStatus(f => f === 'yellow' ? 'all' : 'yellow')}>
          <span className="saf-stat-num">{stats.yellow}</span>
          <span className="saf-stat-label">Final Warning</span>
          <span className="saf-stat-range">2 of one type</span>
        </button>
        <button type="button" className="saf-stat red" aria-pressed={filterStatus === 'red'} onClick={() => setFilterStatus(f => f === 'red' ? 'all' : 'red')}>
          <span className="saf-stat-num">{stats.red}</span>
          <span className="saf-stat-label">Termination</span>
          <span className="saf-stat-range">3 of one type</span>
        </button>
      </div>

      {err && <div className="saf-error" role="alert">{err}<button type="button" onClick={() => setErr(null)} aria-label="Dismiss">✕</button></div>}
      {/* Search */}
      <div className="safety-toolbar">
        <input
          className="saf-search"
          placeholder="Search drivers..."
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
        />
        {filterStatus !== 'all' && (
          <button className="saf-filter-clear" onClick={() => setFilterStatus('all')}>
            Clear filter ✕
          </button>
        )}
      </div>

      {/* Driver list */}
      <div className="safety-list">
        {filteredEmployees.length === 0 && (
          <div className="saf-empty">
            {employees.length === 0 ? (
              <>
                <p>No drivers added yet.</p>
                <p>Click "Add Driver" to get started.</p>
              </>
            ) : (
              <p>No drivers match the current filter.</p>
            )}
          </div>
        )}
        {filteredEmployees.map(emp => {
          const color = getStatusColor(emp.maxCount)
          const empIncidents = incidents.filter(i => i.employee_id === emp.id)
          const isExpanded = expandedId === emp.id
          return (
            <div key={emp.id} className={`saf-card ${color}`}>
              <div className="saf-card-main" onClick={() => setExpandedId(isExpanded ? null : emp.id)}>
                <div className={`saf-card-indicator ${color}`} />
                <div className="saf-card-info">
                  <span className="saf-card-name">{emp.name}</span>
                  <span className={`saf-card-status ${color}`}>{getStatusLabel(emp.maxCount)}</span>
                </div>
                <div className="saf-card-counts">
                  {emp.maxCount === 0 && <span className="saf-count-chip clean">No clips</span>}
                  {CLIP_TYPES.filter(t => emp.counts[t.value] > 0).map(t => {
                    const c = emp.counts[t.value]
                    return (
                      <span key={t.value} className={`saf-count-chip ${getStatusColor(c)}`} title={t.label}>
                        {t.short} {c}/{TERMINATION_COUNT}
                      </span>
                    )
                  })}
                </div>
                <div className="saf-card-actions">
                  {isManager && (
                    <button className="btn-log" onClick={(e) => { e.stopPropagation(); setLogModal(emp.id) }}>
                      + Clip
                    </button>
                  )}
                  <span className={`expand-icon ${isExpanded ? 'open' : ''}`}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="6 9 12 15 18 9"/>
                    </svg>
                  </span>
                </div>
              </div>
              {isExpanded && (
                <div className="saf-card-history">
                  {empIncidents.length === 0 ? (
                    <p className="saf-no-history">No clips recorded.</p>
                  ) : (
                    <div className="saf-incidents">
                      {empIncidents.map(inc => (
                        <div key={inc.id} className="saf-incident">
                          <div className="saf-incident-info">
                            <span className="saf-incident-type">{clipLabel(inc.type)}</span>
                            <span className="saf-incident-date">{inc.date}</span>
                            {inc.note && isManager && <span className="saf-incident-note">{inc.note}</span>}
                          </div>
                          {isManager && (
                            <button className="saf-incident-remove" onClick={() => removeIncident(inc)} aria-label="Remove clip">✕</button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {isManager && (
                    <button className="saf-remove-emp" onClick={() => setRemoveTarget({ id: emp.id, name: emp.name, count: empIncidents.length })}>Remove Driver</button>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Add Driver Modal */}
      {addModal && (
        <div className="modal-overlay" onClick={() => setAddModal(false)}>
          <div className="modal" style={{ maxWidth: 380 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Add Driver</h2>
              <button className="modal-close" onClick={() => setAddModal(false)}>✕</button>
            </div>
            <form onSubmit={addEmployee}>
              <div className="modal-body">
                <label className="field-label">Driver Name</label>
                <input
                  className="field-input"
                  value={addName}
                  onChange={e => setAddName(e.target.value)}
                  placeholder="Full name"
                  autoFocus
                />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-cancel" onClick={() => setAddModal(false)}>Cancel</button>
                <button type="submit" className="btn-confirm" disabled={!addName.trim()}>Add</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Remove Driver: confirm */}
      {removeTarget && (
        <div className="modal-overlay" onClick={() => !removing && setRemoveTarget(null)}>
          <div className="modal" style={{ maxWidth: 380 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Remove {removeTarget.name}?</h2>
              <button className="modal-close" onClick={() => setRemoveTarget(null)} disabled={removing}>✕</button>
            </div>
            <div className="modal-body">
              <p>{softDeleteOn('safety_members') ? `Their ${removeTarget.count} clip${removeTarget.count === 1 ? '' : 's'} stay saved and you can restore them.` : `This also deletes ${removeTarget.count} clip${removeTarget.count === 1 ? '' : 's'}. A backup is saved first.`}</p>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn-cancel" onClick={() => setRemoveTarget(null)} disabled={removing}>Keep</button>
              <button type="button" className="saf-confirm-remove" onClick={removeEmployee} disabled={removing}>{removing ? 'Removing...' : 'Remove'}</button>
            </div>
          </div>
        </div>
      )}
      {toast && (
        <div className="saf-toast" role="status">
          <span>{toast.text}</span>
          <button type="button" onClick={() => { const u = toast.undo; clearTimeout(toastTimer.current); setToast(null); u() }}>Undo</button>
        </div>
      )}
      {/* Log Clip Modal */}
      {logModal && (
        <div className="modal-overlay" onClick={() => setLogModal(null)}>
          <div className="modal" style={{ maxWidth: 420 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Log Unsafe Driving Clip</h2>
              <button className="modal-close" onClick={() => setLogModal(null)}>✕</button>
            </div>
            <form onSubmit={logClip}>
              <div className="modal-body">
                <p style={{ fontSize: 14, color: 'var(--gray-600)', marginBottom: 4 }}>
                  For: <strong>{employees.find(e => e.id === logModal)?.name}</strong>
                </p>

                <label className="field-label">Clip Type</label>
                <div className="saf-type-selector">
                  {CLIP_TYPES.map(t => (
                    <button
                      key={t.value}
                      type="button"
                      className={`saf-type-btn ${clipType === t.value ? 'selected' : ''}`}
                      onClick={() => setClipType(t.value)}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <label className="field-label">Date</label>
                <input
                  className="field-input"
                  type="date"
                  value={clipDate}
                  onChange={e => setClipDate(e.target.value)}
                />

                <label className="field-label">Note (optional)</label>
                <input
                  className="field-input"
                  value={clipNote}
                  onChange={e => setClipNote(e.target.value)}
                  placeholder="What happened (e.g. hard brake, speeding)..."
                />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-cancel" onClick={() => setLogModal(null)}>Cancel</button>
                <button type="submit" className="btn-confirm">Log Clip</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {isManager && <RemovedPeople table="safety_members" reloadKey={employees.length} onRestored={loadSafety} />}
    </div>
  )
}
