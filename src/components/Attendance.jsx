import React, { useState, useEffect, useRef } from 'react'
import { ATT_TYPE_LIST, attPoints, attColor, attStatusLabel, findDuplicate, nextRolloff, rolloffDate, isActiveIncident } from '../dayOpsRules'
import { ERR_TEXT } from '../dayOpsStore'
import { archiveOrAsk } from '../backupData'
import { supabase } from '../supabase'
import { denverToday } from '../dates'
import { activeRows, softRemove, softDeleteOn, confirmPermanent } from '../softDelete'
import RemovedPeople from './RemovedPeople'
import { uid } from '../store'
import './Attendance.css'
// 'Mar 3' style for a YYYY-MM-DD date (read as a calendar day, no time zone shift).
const shortDay = iso => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

// Point values, colors and labels come from dayOpsRules.js (shared with the Day Planner).
const INFRACTION_TYPES = ATT_TYPE_LIST
export default function Attendance({ isManager }) {
  const [employees, setEmployees] = useState([])
  const [incidents, setIncidents] = useState([])
  const [loading, setLoading] = useState(true)
  const [addModal, setAddModal] = useState(false)
  const [logModal, setLogModal] = useState(null) // employee id
  const [addName, setAddName] = useState('')
  const [infractionType, setInfractionType] = useState('late')
  const [infractionNote, setInfractionNote] = useState('')
  const [infractionDate, setInfractionDate] = useState(() => denverToday())
  const [filterStatus, setFilterStatus] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [expandedId, setExpandedId] = useState(null)
  const [err, setErr] = useState(null)       // visible error text
  const [removeTarget, setRemoveTarget] = useState(null) // member waiting for the confirm tap
  const [removing, setRemoving] = useState(false)
  const [toast, setToast] = useState(null)   // { text, undo }
  const toastTimer = useRef(null)

  useEffect(() => {
    loadAttendance()
  }, [])

  async function loadAttendance() {
    setLoading(true)
    const [
      { data: empData, error: empErr },
      { data: incData, error: incErr },
    ] = await Promise.all([
      activeRows('attendance_members', f => { const q = supabase.from('attendance_members').select('*'); return (f ? q.is('removed_at', null) : q).order('name') }),
      supabase.from('attendance_incidents').select('*').order('created_at', { ascending: false }),
    ])
    if (empErr) console.error(empErr)
    if (incErr) console.error(incErr)
    setErr(empErr || incErr ? "Couldn't load attendance. Check your connection and try again." : null)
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
    const { error } = await supabase.from('attendance_members').insert({ id, name })
    if (error) { console.error(error); setErr(ERR_TEXT); return }
    setErr(null)
    setEmployees(prev => [...prev, { id, name }].sort((a, b) => a.name.localeCompare(b.name)))
    setAddName('')
    setAddModal(false)
  }

  // Asks first (removeTarget), saves a backup, then deletes. Soft remove: incidents are kept and can be restored (a real delete only if removed_at is missing).
  async function removeEmployee() {
    const emp = removeTarget
    if (!emp || removing) return
    setRemoving(true)
    const mine = incidents.filter(i => i.employee_id === emp.id)
    const okToDelete = await archiveOrAsk('attendance_member', emp.name, { member: { id: emp.id, name: emp.name }, incidents: mine })
    if (!okToDelete) { setRemoving(false); return }
    const { error, cancelled } = await softRemove(supabase, 'attendance_members', [emp.id], undefined, confirmPermanent(emp.name))
    setRemoving(false)
    if (cancelled) { setRemoveTarget(null); return }
    if (error) { console.error(error); setErr(ERR_TEXT); setRemoveTarget(null); return }
    setErr(null)
    setEmployees(prev => prev.filter(e => e.id !== emp.id))
    setIncidents(prev => prev.filter(i => i.employee_id !== emp.id))
    setRemoveTarget(null)
  }
  async function logInfraction(e) {
    e.preventDefault()
    if (!logModal) return
    const id = uid()
    const type = INFRACTION_TYPES.find(t => t.value === infractionType)
    const { error } = await supabase.from('attendance_incidents').insert({
      id,
      employee_id: logModal,
      type: infractionType,
      points: type.points,
      note: infractionNote.trim() || null,
      date: infractionDate,
    })
    if (error) { console.error(error); setErr(ERR_TEXT); return }
    setErr(null)
    setIncidents(prev => [{ id, employee_id: logModal, type: infractionType, points: type.points, note: infractionNote.trim() || null, date: infractionDate, created_at: new Date().toISOString() }, ...prev])
    setLogModal(null)
    setInfractionType('late')
    setInfractionNote('')
    setInfractionDate(denverToday())
  }

  // Deletes now, offers Undo for 5 seconds (undo puts the same row back).
  async function removeIncident(inc) {
    const { error } = await supabase.from('attendance_incidents').delete().eq('id', inc.id)
    if (error) { console.error(error); setErr(ERR_TEXT); return }
    setErr(null)
    setIncidents(prev => prev.filter(i => i.id !== inc.id))
    clearTimeout(toastTimer.current)
    setToast({ text: 'Incident removed', undo: async () => {
      const { error: e2 } = await supabase.from('attendance_incidents').insert({ id: inc.id, employee_id: inc.employee_id, type: inc.type, points: inc.points, note: inc.note, date: inc.date })
      if (e2) { console.error(e2); setErr("Couldn't undo. Log the incident again."); return }
      setIncidents(prev => [inc, ...prev])
    } })
    toastTimer.current = setTimeout(() => setToast(null), 5000)
  }
  function getPoints(employeeId) {
    return attPoints(incidents.filter(i => i.employee_id === employeeId))
  }

  // Filtered and sorted employees
  const filteredEmployees = employees
    .map(emp => ({ ...emp, points: getPoints(emp.id) }))
    .filter(emp => {
      return filterStatus === 'all' || attColor(emp.points) === filterStatus
    })
    .filter(emp => emp.name.toLowerCase().includes(searchQuery.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name))

  const stats = {
    total: employees.length,
    green: employees.filter(e => attColor(getPoints(e.id)) === 'green').length,
    yellow: employees.filter(e => attColor(getPoints(e.id)) === 'yellow').length,
    red: employees.filter(e => attColor(getPoints(e.id)) === 'red').length,
  }

  if (loading) {
    return <div className="attendance-loading"><div className="loading-spinner" /><p>Loading attendance...</p></div>
  }

  return (
    <div className="attendance">
      <div className="attendance-header-row">
        <div>
          <h2 className="attendance-title">Attendance Tracker</h2>
          <p className="attendance-subtitle">{stats.total} team members</p>
        </div>
        {isManager && (
          <button className="btn btn-primary" onClick={() => setAddModal(true)}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            Add Employee
          </button>
        )}
      </div>

      {/* Stats cards */}
      <div className="attendance-stats">
        <button type="button" className="att-stat green" aria-pressed={filterStatus === 'green'} onClick={() => setFilterStatus(f => f === 'green' ? 'all' : 'green')}>
          <span className="att-stat-num">{stats.green}</span>
          <span className="att-stat-label">Good Standing</span>
          <span className="att-stat-range">0-5 pts</span>
        </button>
        <button type="button" className="att-stat yellow" aria-pressed={filterStatus === 'yellow'} onClick={() => setFilterStatus(f => f === 'yellow' ? 'all' : 'yellow')}>
          <span className="att-stat-num">{stats.yellow}</span>
          <span className="att-stat-label">Warning</span>
          <span className="att-stat-range">6-7 pts</span>
        </button>
        <button type="button" className="att-stat red" aria-pressed={filterStatus === 'red'} onClick={() => setFilterStatus(f => f === 'red' ? 'all' : 'red')}>
          <span className="att-stat-num">{stats.red}</span>
          <span className="att-stat-label">Critical</span>
          <span className="att-stat-range">8+ pts</span>
        </button>
      </div>

      {err && <div className="att-error" role="alert">{err}<button type="button" onClick={() => setErr(null)} aria-label="Dismiss">✕</button></div>}
      {/* Search */}
      <div className="attendance-toolbar">
        <input
          className="att-search"
          placeholder="Search employees..."
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
        />
        {filterStatus !== 'all' && (
          <button className="att-filter-clear" onClick={() => setFilterStatus('all')}>
            Clear filter ✕
          </button>
        )}
      </div>

      {/* Point system legend */}
      <div className="att-legend">
        {INFRACTION_TYPES.map(t => (
          <span key={t.value} className="att-legend-item">
            <span className="att-legend-pts">+{t.points}</span> {t.label}
          </span>
        ))}
      </div>

      {/* Employee list */}
      <div className="attendance-list">
        {filteredEmployees.length === 0 && (
          <div className="att-empty">
            {employees.length === 0 ? (
              <>
                <p>No employees added yet.</p>
                <p>Click "Add Employee" to get started.</p>
              </>
            ) : (
              <p>No employees match the current filter.</p>
            )}
          </div>
        )}
        {filteredEmployees.map(emp => {
          const color = attColor(emp.points)
          const empIncidents = incidents.filter(i => i.employee_id === emp.id)
          const isExpanded = expandedId === emp.id
          return (
            <div key={emp.id} className={`att-card ${color}`}>
              <div className="att-card-main" onClick={() => setExpandedId(isExpanded ? null : emp.id)}>
                <div className={`att-card-indicator ${color}`} />
                <div className="att-card-info">
                  <span className="att-card-name">{emp.name}</span>
                  <span className={`att-card-status ${color}`}>{attStatusLabel(emp.points)}</span>
                  {(() => { const n = nextRolloff(empIncidents); return n ? <span className="att-card-rolloff">{n.points} {n.points === 1 ? 'pt drops' : 'pts drop'} off {shortDay(n.date)}</span> : null })()}
                </div>
                <div className="att-card-points">
                  <span className={`att-points-badge ${color}`}>{emp.points} {emp.points === 1 ? 'pt' : 'pts'}</span>
                </div>
                <div className="att-card-actions">
                  {isManager && (
                    <button className="btn-log" onClick={(e) => { e.stopPropagation(); setLogModal(emp.id) }}>
                      + Log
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
                <div className="att-card-history">
                  {empIncidents.length === 0 ? (
                    <p className="att-no-history">No incidents recorded.</p>
                  ) : (
                    <div className="att-incidents">
                      {empIncidents.map(inc => {
                        const type = INFRACTION_TYPES.find(t => t.value === inc.type)
                        const off = rolloffDate(inc)
                        const active = isActiveIncident(inc)
                        return (
                          <div key={inc.id} className={'att-incident' + (active ? '' : ' is-rolled')}>
                            <div className="att-incident-info">
                              <span className="att-incident-type">{type?.label || inc.type}</span>
                              <span className="att-incident-date">{inc.date}{off && (active ? ` · drops off ${shortDay(off)}` : ' · rolled off')}</span>
                              {/* Notes are for managers only; everyone else sees points, type and date. */}
                              {inc.note && isManager && <span className="att-incident-note">{inc.note}</span>}
                            </div>
                            <span className="att-incident-pts">+{inc.points}</span>
                            {isManager && (
                              <button className="att-incident-remove" onClick={() => removeIncident(inc)} aria-label="Remove incident">✕</button>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                  {isManager && (
                    <button className="att-remove-emp" onClick={() => setRemoveTarget({ id: emp.id, name: emp.name, count: empIncidents.length })}>Remove Employee</button>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Add Employee Modal */}
      {addModal && (
        <div className="modal-overlay" onClick={() => setAddModal(false)}>
          <div className="modal" style={{ maxWidth: 380 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Add Employee</h2>
              <button className="modal-close" onClick={() => setAddModal(false)}>✕</button>
            </div>
            <form onSubmit={addEmployee}>
              <div className="modal-body">
                <label className="field-label">Employee Name</label>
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

      {/* Remove Employee: confirm */}
      {removeTarget && (
        <div className="modal-overlay" onClick={() => !removing && setRemoveTarget(null)}>
          <div className="modal" style={{ maxWidth: 380 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Remove {removeTarget.name}?</h2>
              <button className="modal-close" onClick={() => setRemoveTarget(null)} disabled={removing}>✕</button>
            </div>
            <div className="modal-body">
              <p>{softDeleteOn('attendance_members') ? `Their ${removeTarget.count} incident${removeTarget.count === 1 ? '' : 's'} stay saved and you can restore them.` : `This also deletes ${removeTarget.count} incident${removeTarget.count === 1 ? '' : 's'}. A backup is saved first.`}</p>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn-cancel" onClick={() => setRemoveTarget(null)} disabled={removing}>Keep</button>
              <button type="button" className="att-confirm-remove" onClick={removeEmployee} disabled={removing}>{removing ? 'Removing...' : 'Remove'}</button>
            </div>
          </div>
        </div>
      )}
      {toast && (
        <div className="att-toast" role="status">
          <span>{toast.text}</span>
          <button type="button" onClick={() => { const u = toast.undo; clearTimeout(toastTimer.current); setToast(null); u() }}>Undo</button>
        </div>
      )}
      {/* Log Infraction Modal */}
      {logModal && (
        <div className="modal-overlay" onClick={() => setLogModal(null)}>
          <div className="modal" style={{ maxWidth: 420 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Log Incident</h2>
              <button className="modal-close" onClick={() => setLogModal(null)}>✕</button>
            </div>
            <form onSubmit={logInfraction}>
              <div className="modal-body">
                <p style={{ fontSize: 14, color: 'var(--gray-600)', marginBottom: 4 }}>
                  For: <strong>{employees.find(e => e.id === logModal)?.name}</strong>
                </p>

                <label className="field-label">Incident Type</label>
                <div className="att-type-selector">
                  {INFRACTION_TYPES.map(t => (
                    <button
                      key={t.value}
                      type="button"
                      className={`att-type-btn ${infractionType === t.value ? 'selected' : ''}`}
                      onClick={() => setInfractionType(t.value)}
                    >
                      <span className="att-type-pts">+{t.points}</span>
                      <span className="att-type-label">{t.label}</span>
                    </button>
                  ))}
                </div>

                <label className="field-label">Date</label>
                <input
                  className="field-input"
                  type="date"
                  value={infractionDate}
                  onChange={e => setInfractionDate(e.target.value)}
                />

                <label className="field-label">Note (optional)</label>
                <input
                  className="field-input"
                  value={infractionNote}
                  onChange={e => setInfractionNote(e.target.value)}
                  placeholder="Any additional context..."
                />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-cancel" onClick={() => setLogModal(null)}>Cancel</button>
                <button type="submit" className="btn-confirm">Log Incident</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {isManager && <RemovedPeople table="attendance_members" reloadKey={employees.length} onRestored={loadAttendance} />}
    </div>
  )
}
