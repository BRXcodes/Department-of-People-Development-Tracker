import React, { useState, useEffect } from 'react'
import { supabase } from '../supabase'
import { denverWall } from '../dates'
import { uid } from '../store'
import { DAYS, parseSchedule, pickWeek, shiftsLeft, dayGroups, shiftRank, isMonday } from '../slcLogic'
import './SlcCalendar.css'

const SHIFT_COLORS = {
  'Morning lead': '#10B981',
  'Afternoon lead': '#3B82F6',
  'Morning Crew': '#F59E0B',
  'Afternoon Crew': '#8B5CF6',
  '2nd shift ops': '#EC4899',
  'First Shift Ops': '#06B6D4',
  '6:30 Scenario': '#EF4444',
  'Sunday Crew': '#F97316',
  'Truck Maitenence': '#6B7280',
}

function getShiftColor(shift) {
  return SHIFT_COLORS[shift] || (/mai/i.test(shift || '') ? SHIFT_COLORS['Truck Maitenence'] : '#6B7280')
}

export default function SlcCalendar({ isManager }) {
  const [schedule, setSchedule] = useState([])
  const [weekStart, setWeekStart] = useState('')
  const [loading, setLoading] = useState(true)
  const [importModal, setImportModal] = useState(false)
  const [importText, setImportText] = useState('')
  const [importError, setImportError] = useState('')
  const [importBusy, setImportBusy] = useState(false)
  const [saved, setSaved] = useState([])   // every saved week (id, week_start)
  const [importWeekStart, setImportWeekStart] = useState(() => {
    // Default to next Monday
    const now = denverWall()
    const day = now.getDay()
    const daysUntilMon = day === 0 ? 1 : 8 - day
    const nextMon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysUntilMon)
    return `${nextMon.getFullYear()}-${String(nextMon.getMonth() + 1).padStart(2, '0')}-${String(nextMon.getDate()).padStart(2, '0')}`
  })
  const [filterShift, setFilterShift] = useState('all')
  const [filterDay, setFilterDay] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')

  useEffect(() => {
    loadSchedule()
  }, [])

  async function loadSchedule() {
    setLoading(true)
    const { data, error } = await supabase
      .from('slc_schedule')
      .select('*')
      .order('week_start', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(12)
    if (error) console.error(error)
    setSaved(data || [])
    const pick = pickWeek(data || [])
    if (pick) {
      setSchedule(pick.data || [])
      setWeekStart(pick.week_start || '')
    }
    setLoading(false)
  }

  const parsed = parseSchedule(importText)
  const existingWeek = saved.find(r => r.week_start === importWeekStart)

  async function handleImport(e) {
    e.preventDefault()
    if (importBusy) return
    setImportError('')
    if (parsed.rows.length === 0) {
      setImportError('No valid data found. Make sure you paste the bookmarklet output.')
      return
    }
    if (existingWeek && !window.confirm(`A schedule for the week of ${importWeekStart} is already saved. Replace it?`)) return
    setImportBusy(true)
    // Replace the saved week in place, so every reader sees one row per week.
    const req = existingWeek
      ? supabase.from('slc_schedule').update({ data: parsed.rows }).eq('id', existingWeek.id)
      : supabase.from('slc_schedule').insert({ id: uid(), week_start: importWeekStart, data: parsed.rows })
    const { error } = await req
    setImportBusy(false)
    if (error) { console.error(error); setImportError(`Not saved: ${error.message}. The schedule on screen is unchanged.`); return }
    setSchedule(parsed.rows)
    setWeekStart(importWeekStart)
    setImportModal(false)
    setImportText('')
    loadSchedule()
  }

  // Get unique shifts for filter
  const allShifts = [...new Set(schedule.flatMap(s => s.shifts.filter(Boolean)))]

  const now = denverWall()
  const filtered = schedule
    .filter(s => {
      if (filterShift === 'all') return true
      if (filterShift === 'off') return s.shifts.some(sh => !sh)
      return s.shifts.includes(filterShift)
    })
    .filter(s => {
      if (filterDay === 'all') return true
      const dayIdx = DAYS.indexOf(filterDay)
      return dayIdx >= 0 && s.shifts[dayIdx] !== null
    })
    .filter(s => s.name.toLowerCase().includes(searchQuery.toLowerCase()))

  if (loading) {
    return <div className="slc-loading"><div className="loading-spinner" /><p>Loading schedule...</p></div>
  }

  return (
    <div className="slc-calendar">
      <div className="slc-header-row">
        <div>
          <h2 className="slc-title">SLC Calendar</h2>
          {weekStart && (
            <p className="slc-subtitle">
              Week of {new Date(weekStart + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
              {(Date.now() - new Date(weekStart + 'T00:00:00')) / 86400000 >= 7 && (
                <span className="slc-stale"> · Not this week's schedule. Import the latest.</span>
              )}
            </p>
          )}
        </div>
        {isManager && (
        <button className="btn btn-primary" onClick={() => setImportModal(true)}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
          Import Schedule
        </button>
        )}
      </div>

      {schedule.length > 0 && (
        <>
          {/* Weekly summary calendar */}
          <div className="slc-week-summary">
            {DAYS.map((day, dayIdx) => {
              const groups = dayGroups(schedule, dayIdx)
              const today = denverWall()
              const todayDay = today.getDay()
              // Without a week date we can only match the weekday; with one, match the real date.
              let isToday = !weekStart && (todayDay === 0 ? 6 : todayDay - 1) === dayIdx
              let dateLabel = day.slice(0, 3)
              if (weekStart) {
                const ws = new Date(weekStart + 'T00:00:00')
                const d = new Date(ws)
                d.setDate(ws.getDate() + dayIdx)
                dateLabel = `${day.slice(0, 3)} ${d.getDate()}`
                isToday = d.toDateString() === today.toDateString()
              }
              return (
                <div key={day} className={`slc-summary-day ${isToday ? 'today' : ''}`}>
                  <div className="slc-summary-day-header">
                    <span className="slc-summary-day-name">{dateLabel}</span>
                    {isToday && <span className="slc-summary-today-badge">Today</span>}
                  </div>
                  {groups.map(g => (
                    <div key={g.shift} className="slc-summary-group">
                      <span className="slc-summary-label" style={{ color: getShiftColor(g.shift) }}>{g.shift}</span>
                      {g.names.map(n => <span key={n} className="slc-summary-name">{n}</span>)}
                    </div>
                  ))}
                  {groups.length === 0 && <span className="slc-summary-empty">—</span>}
                </div>
              )
            })}
          </div>

          {/* Filter and search */}
          <div className="slc-toolbar">
            <input
              className="slc-search"
              placeholder="Search employees..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
            <select
              className="slc-filter-select"
              value={filterShift}
              onChange={e => setFilterShift(e.target.value)}
            >
              <option value="all">All Shifts</option>
              <option value="off">Off / Unassigned</option>
              {allShifts.sort().map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <div className="slc-day-filters">
            <button
              className={`slc-day-filter-btn ${filterDay === 'all' ? 'active' : ''}`}
              onClick={() => setFilterDay('all')}
            >
              All Days
            </button>
            {DAYS.map(d => (
              <button
                key={d}
                className={`slc-day-filter-btn ${filterDay === d ? 'active' : ''}`}
                onClick={() => setFilterDay(f => f === d ? 'all' : d)}
              >
                {d.slice(0, 3)}
              </button>
            ))}
          </div>

          {/* Schedule grid */}
          {filterDay === 'all' ? (
          <div className="slc-grid-wrapper">
            <div className="slc-grid">
              <div className="slc-grid-header">
                <div className="slc-name-col">Name</div>
                {DAYS.map(d => (
                  <div key={d} className="slc-day-col">{d.slice(0, 3)}</div>
                ))}
              </div>
              {filtered.map(row => (
                <div key={row.name} className="slc-grid-row">
                  <div className="slc-name-cell">
                    <span>{row.name}</span>
                    <span className={`slc-hours-badge ${row.hours >= 40 ? 'red' : row.hours >= 31 ? 'green' : row.hours >= 16 ? 'yellow' : 'orange'}`}>
                      {row.hours}h
                    </span>
                    <span className="slc-shifts-badge">
                      {shiftsLeft(row, weekStart, now)} shift{shiftsLeft(row, weekStart, now) === 1 ? '' : 's'} left
                    </span>
                  </div>
                  {row.shifts.map((shift, i) => (
                    <div key={i} className={`slc-shift-cell ${shift ? '' : 'off'}`}>
                      {shift ? (
                        <span className="slc-shift-badge" style={{ borderLeftColor: getShiftColor(shift) }}>
                          {shift}
                        </span>
                      ) : (
                        <span className="slc-off">—</span>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
          ) : (
          <div className="slc-day-grouped">
            {(() => {
              const dayIdx = DAYS.indexOf(filterDay)
              // Group filtered employees by their shift for this day
              const groups = {}
              filtered.forEach(row => {
                const shift = row.shifts[dayIdx] || 'Unassigned'
                if (!groups[shift]) groups[shift] = []
                groups[shift].push(row)
              })
              // Sort groups by shift order
              const sortedShifts = Object.keys(groups).sort((a, b) => {
                if (a === 'Unassigned') return 1
                if (b === 'Unassigned') return -1
                return shiftRank(a) - shiftRank(b) || a.localeCompare(b)
              })
              return sortedShifts.map(shift => (
                <div key={shift} className="slc-shift-group">
                  <div className="slc-shift-group-header">
                    <span className="slc-shift-group-dot" style={{ background: getShiftColor(shift) }} />
                    <span className="slc-shift-group-label">{shift}</span>
                    <span className="slc-shift-group-count">{groups[shift].length}</span>
                  </div>
                  <div className="slc-shift-group-members">
                    {groups[shift].sort((a, b) => a.name.localeCompare(b.name)).map(row => (
                      <div key={row.name} className="slc-member-chip">
                        <span className="slc-member-chip-name">{row.name}</span>
                        <span className={`slc-hours-badge ${row.hours >= 40 ? 'red' : row.hours >= 31 ? 'green' : row.hours >= 16 ? 'yellow' : 'orange'}`}>
                          {row.hours}h
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            })()}
          </div>
          )}
        </>
      )}

      {schedule.length === 0 && (
        <div className="slc-empty">
          <p>No schedule imported yet.</p>
          <p>Use the bookmarklet on Southwind, then click "Import Schedule" and paste the data.</p>
        </div>
      )}

      {/* Import Modal */}
      {importModal && (
        <div className="modal-overlay" onClick={() => setImportModal(false)}>
          <div className="modal" style={{ maxWidth: 520 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Import Schedule</h2>
              <button className="modal-close" onClick={() => setImportModal(false)}>✕</button>
            </div>
            <form onSubmit={handleImport}>
              <div className="modal-body">
                <label className="field-label">Week Starting (Monday)</label>
                <input
                  className="field-input"
                  type="date"
                  value={importWeekStart}
                  onChange={e => setImportWeekStart(e.target.value)}
                />

                <label className="field-label">Paste schedule data from bookmarklet</label>
                <textarea
                  className="field-input"
                  value={importText}
                  onChange={e => setImportText(e.target.value)}
                  placeholder="Name,Monday,Tuesday,Wednesday..."
                  rows={8}
                  autoFocus
                />
                <p style={{ fontSize: 12, color: 'var(--gray-400)' }}>
                  Go to Southwind → click the "Extract Schedule" bookmark → paste here
                </p>
                {importText.trim() && (
                  <div className="slc-preview" role="status">
                    <b>Week of {importWeekStart}:</b> {parsed.rows.length} {parsed.rows.length === 1 ? 'person' : 'people'}
                    {parsed.skipped.length > 0 && `, ${parsed.skipped.length} line${parsed.skipped.length === 1 ? '' : 's'} skipped (${parsed.skipped.slice(0, 5).join(', ')})`}
                    {parsed.rows.slice(0, 3).map(r => <div key={r.name}>{r.name}: {r.shifts.filter(Boolean).length} shifts, {r.hours}h</div>)}
                    {parsed.warnings.map(w => <div key={w} className="slc-preview-warn">{w}</div>)}
                    {!isMonday(importWeekStart) && <div className="slc-preview-warn">That date is not a Monday.</div>}
                    {existingWeek && <div className="slc-preview-warn">A schedule for this week is already saved. Importing replaces it.</div>}
                  </div>
                )}
                {importError && <p className="slc-import-error" role="alert">{importError}</p>}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-cancel" onClick={() => setImportModal(false)}>Cancel</button>
                <button type="submit" className="btn-confirm" disabled={!importText.trim() || importBusy}>{importBusy ? 'Saving...' : `Import week of ${importWeekStart}`}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
