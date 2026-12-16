import React, { useState, useEffect, useMemo } from 'react'
import { supabase } from '../supabase'
import { uid } from '../store'
import './HQ.css'

// ─── Constants (must match Attendance.jsx and Safety.jsx) ───────────────────
const ATT_THRESHOLDS = { yellow: 6, red: 8 }
const CLIP_TYPES = ['seatbelt', 'distracted', 'backing']
const SAFETY_TERMINATION = 3
const PATTERN_WINDOW_DAYS = 60   // look-back for pattern detection
const STREAK_MILESTONES = [14, 30, 60, 90]

// ─── Pure helpers ────────────────────────────────────────────────────────────
function attPoints(incidents) {
  const PTS = { ncns: 10, same_day: 4, late_30: 2, late: 1 }
  return incidents.reduce((s, i) => s + (PTS[i.type] ?? i.points ?? 0), 0)
}

function safetyMaxCount(incidents) {
  const counts = {}
  for (const t of CLIP_TYPES) counts[t] = 0
  for (const i of incidents) if (counts[i.type] != null) counts[i.type]++
  return Math.max(0, ...Object.values(counts))
}

function attColor(pts) {
  if (pts >= ATT_THRESHOLDS.red) return 'red'
  if (pts >= ATT_THRESHOLDS.yellow) return 'yellow'
  return 'green'
}

function safetyColor(max) {
  if (max >= SAFETY_TERMINATION) return 'red'
  if (max === SAFETY_TERMINATION - 1) return 'yellow'
  return 'green'
}

function combinedColor(ac, sc) {
  if (ac === 'red' || sc === 'red') return 'red'
  if (ac === 'yellow' || sc === 'yellow') return 'yellow'
  return 'green'
}

function combinedScore(attPts, safetyMax) {
  // 0–100, lower = better
  const attScore = Math.min(100, (attPts / 10) * 100)
  const safetyScore = Math.min(100, (safetyMax / SAFETY_TERMINATION) * 100)
  return Math.round((attScore + safetyScore) / 2)
}

function daysSince(dateStr) {
  if (!dateStr) return Infinity
  const d = new Date(dateStr)
  const now = new Date()
  return Math.floor((now - d) / 86400000)
}

function streakDays(incidents) {
  if (!incidents.length) return Infinity // no incidents ever = infinite streak
  const sorted = [...incidents].sort((a, b) => new Date(b.date) - new Date(a.date))
  return daysSince(sorted[0].date)
}

function detectPatterns(attIncidents) {
  const flags = []
  const recent = attIncidents.filter(i => daysSince(i.date) <= PATTERN_WINDOW_DAYS)

  // Monday pattern: 3+ callouts on a Monday
  const mondays = recent.filter(i => new Date(i.date + 'T12:00:00').getDay() === 1)
  if (mondays.length >= 3) flags.push(`${mondays.length} Monday callouts in ${PATTERN_WINDOW_DAYS} days`)

  // Friday pattern
  const fridays = recent.filter(i => new Date(i.date + 'T12:00:00').getDay() === 5)
  if (fridays.length >= 3) flags.push(`${fridays.length} Friday callouts in ${PATTERN_WINDOW_DAYS} days`)

  // Frequency spike: more incidents this month vs last
  const now = new Date()
  const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const thisMonth = attIncidents.filter(i => new Date(i.date) >= thisMonthStart).length
  const lastMonth = attIncidents.filter(i => new Date(i.date) >= lastMonthStart && new Date(i.date) < thisMonthStart).length
  if (thisMonth > 0 && lastMonth > 0 && thisMonth >= lastMonth * 2) {
    flags.push(`Frequency doubled this month (${lastMonth} → ${thisMonth})`)
  }

  return flags
}

function streakLabel(days) {
  if (days === Infinity) return 'No incidents ever'
  if (days === 0) return 'Incident today'
  return `${days}d clean`
}

function nextMilestone(days) {
  if (days === Infinity) return null
  return STREAK_MILESTONES.find(m => m > days) ?? null
}

export default function HQ({ isManager, onViewProfile }) {
  const [attMembers, setAttMembers] = useState([])
  const [attIncidents, setAttIncidents] = useState([])
  const [safetyMembers, setSafetyMembers] = useState([])
  const [safetyIncidents, setSafetyIncidents] = useState([])
  const [coachingLogs, setCoachingLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [filterStatus, setFilterStatus] = useState('all') // all | red | yellow | green
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState('risk') // risk | name | streak
  const [expandedId, setExpandedId] = useState(null)
  const [coachModal, setCoachModal] = useState(null) // { employeeId, trigger, title }
  const [coachOutcome, setCoachOutcome] = useState('')
  const [coachAction, setCoachAction] = useState('')
  const [coachFollowUp, setCoachFollowUp] = useState('')
  const [winModal, setWinModal] = useState(null) // employeeId
  const [winTitle, setWinTitle] = useState('')
  const [winNote, setWinNote] = useState('')
  const [wins, setWins] = useState([])

  useEffect(() => { loadAll() }, [])

  async function loadAll() {
    setLoading(true)
    const [
      { data: am }, { data: ai },
      { data: sm }, { data: si },
      { data: cl }, { data: ew },
    ] = await Promise.all([
      supabase.from('attendance_members').select('*').order('name'),
      supabase.from('attendance_incidents').select('*'),
      supabase.from('safety_members').select('*').order('name'),
      supabase.from('safety_incidents').select('*'),
      supabase.from('coaching_logs').select('*').order('created_at', { ascending: false }),
      supabase.from('employee_wins').select('*').order('date', { ascending: false }),
    ])
    setAttMembers(am || [])
    setAttIncidents(ai || [])
    setSafetyMembers(sm || [])
    setSafetyIncidents(si || [])
    setCoachingLogs(cl || [])
    setWins(ew || [])
    setLoading(false)
  }

  // Build unified employee list — join by name (attendance is source of truth)
  const employees = useMemo(() => {
    return attMembers.map(am => {
      const myAttInc = attIncidents.filter(i => i.employee_id === am.id)
      const sm = safetyMembers.find(s => s.id === am.id || s.name.trim().toLowerCase() === am.name.trim().toLowerCase())
      const mySafetyInc = sm ? safetyIncidents.filter(i => i.employee_id === sm.id) : []
      const myAllInc = [...myAttInc, ...mySafetyInc]

      const pts = attPoints(myAttInc)
      const safetyMax = safetyMaxCount(mySafetyInc)
      const ac = attColor(pts)
      const sc = safetyColor(safetyMax)
      const color = combinedColor(ac, sc)
      const score = combinedScore(pts, safetyMax)
      const streak = streakDays(myAllInc)
      const patterns = detectPatterns(myAttInc)
      const openCoaching = coachingLogs.filter(c => c.employee_id === am.id && !c.completed_at)
      const myWins = wins.filter(w => w.employee_id === am.id)

      return {
        id: am.id,
        name: am.name,
        safetyId: sm?.id ?? null,
        attPts: pts,
        safetyMax,
        attColor: ac,
        safetyColor: sc,
        color,
        score,
        streak,
        patterns,
        openCoaching,
        myWins,
        attIncidents: myAttInc,
        safetyIncidents: mySafetyInc,
      }
    })
  }, [attMembers, attIncidents, safetyMembers, safetyIncidents, coachingLogs, wins])

  const stats = useMemo(() => ({
    total: employees.length,
    red: employees.filter(e => e.color === 'red').length,
    yellow: employees.filter(e => e.color === 'yellow').length,
    green: employees.filter(e => e.color === 'green').length,
    needsCoaching: employees.filter(e => e.openCoaching.length > 0).length,
    patternsFound: employees.filter(e => e.patterns.length > 0).length,
  }), [employees])

  // Action queue: who needs attention right now, in priority order
  const actionQueue = useMemo(() => {
    return employees
      .filter(e => e.color !== 'green' || e.patterns.length > 0)
      .sort((a, b) => {
        const rank = { red: 0, yellow: 1, green: 2 }
        return rank[a.color] - rank[b.color] || b.score - a.score
      })
      .slice(0, 8)
  }, [employees])

  const filtered = useMemo(() => {
    return employees
      .filter(e => {
        if (filterStatus !== 'all' && e.color !== filterStatus) return false
        if (search && !e.name.toLowerCase().includes(search.toLowerCase())) return false
        return true
      })
      .sort((a, b) => {
        if (sortBy === 'risk') {
          const rank = { red: 0, yellow: 1, green: 2 }
          return rank[a.color] - rank[b.color] || b.score - a.score
        }
        if (sortBy === 'streak') return a.streak === Infinity ? -1 : b.streak === Infinity ? 1 : b.streak - a.streak
        return a.name.localeCompare(b.name)
      })
  }, [employees, filterStatus, search, sortBy])

  async function openCoachModal(emp, trigger, title) {
    setCoachModal({ employeeId: emp.id, employeeName: emp.name, trigger, title })
    setCoachOutcome('')
    setCoachAction('')
    setCoachFollowUp('')
  }

  async function saveCoaching(e) {
    e.preventDefault()
    const id = uid()
    const row = {
      id,
      employee_id: coachModal.employeeId,
      trigger: coachModal.trigger,
      title: coachModal.title,
      outcome: coachOutcome.trim() || null,
      action_required: coachAction.trim() || null,
      follow_up_date: coachFollowUp || null,
    }
    const { error } = await supabase.from('coaching_logs').insert(row)
    if (error) { console.error(error); return }
    setCoachingLogs(prev => [{ ...row, created_at: new Date().toISOString() }, ...prev])
    setCoachModal(null)
  }

  async function resolveCoaching(logId) {
    const { error } = await supabase.from('coaching_logs').update({ completed_at: new Date().toISOString() }).eq('id', logId)
    if (error) { console.error(error); return }
    setCoachingLogs(prev => prev.map(c => c.id === logId ? { ...c, completed_at: new Date().toISOString() } : c))
  }

  async function saveWin(e) {
    e.preventDefault()
    const id = uid()
    const row = {
      id,
      employee_id: winModal,
      title: winTitle.trim(),
      note: winNote.trim() || null,
      date: new Date().toISOString().slice(0, 10),
    }
    const { error } = await supabase.from('employee_wins').insert(row)
    if (error) { console.error(error); return }
    setWins(prev => [{ ...row, created_at: new Date().toISOString() }, ...prev])
    setWinModal(null)
    setWinTitle('')
    setWinNote('')
  }

  if (loading) return (
    <div className="hq-loading">
      <div className="loading-spinner" />
      <p>Loading HQ...</p>
    </div>
  )

  return (
    <div className="hq">

      {/* ── Header ── */}
      <div className="hq-header">
        <div>
          <h2 className="hq-title">Team HQ</h2>
          <p className="hq-subtitle">{stats.total} people · live team health</p>
        </div>
      </div>

      {/* ── Stat strip ── */}
      <div className="hq-stats">
        <div className="hq-stat red" onClick={() => setFilterStatus(f => f === 'red' ? 'all' : 'red')}>
          <span className="hq-stat-num">{stats.red}</span>
          <span className="hq-stat-label">Critical</span>
        </div>
        <div className="hq-stat yellow" onClick={() => setFilterStatus(f => f === 'yellow' ? 'all' : 'yellow')}>
          <span className="hq-stat-num">{stats.yellow}</span>
          <span className="hq-stat-label">Warning</span>
        </div>
        <div className="hq-stat green" onClick={() => setFilterStatus(f => f === 'green' ? 'all' : 'green')}>
          <span className="hq-stat-num">{stats.green}</span>
          <span className="hq-stat-label">Good Standing</span>
        </div>
        <div className="hq-stat blue" onClick={() => setFilterStatus('all')}>
          <span className="hq-stat-num">{stats.needsCoaching}</span>
          <span className="hq-stat-label">Open Coaching</span>
        </div>
        <div className="hq-stat orange" onClick={() => setFilterStatus('all')}>
          <span className="hq-stat-num">{stats.patternsFound}</span>
          <span className="hq-stat-label">Patterns Flagged</span>
        </div>
      </div>

      {/* ── Action Queue ── */}
      {actionQueue.length > 0 && (
        <div className="hq-section">
          <h3 className="hq-section-title">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
            Needs Action
          </h3>
          <div className="hq-queue">
            {actionQueue.map(emp => (
              <div key={emp.id} className={`hq-queue-item ${emp.color}`}>
                <div className={`hq-queue-dot ${emp.color}`} />
                <div className="hq-queue-info">
                  <span className="hq-queue-name">{emp.name}</span>
                  <span className="hq-queue-reason">
                    {emp.attColor === 'red' && 'Attendance critical · '}
                    {emp.attColor === 'yellow' && 'Attendance warning · '}
                    {emp.safetyColor === 'red' && 'Safety termination · '}
                    {emp.safetyColor === 'yellow' && 'Safety warning · '}
                    {emp.patterns.length > 0 && emp.patterns[0]}
                  </span>
                </div>
                <div className="hq-queue-actions">
                  {emp.openCoaching.length > 0 && (
                    <span className="hq-coaching-badge">{emp.openCoaching.length} open</span>
                  )}
                  {isManager && (
                    <button className="hq-btn-coach" onClick={() => openCoachModal(emp, 'manual', `1-on-1 with ${emp.name}`)}>
                      Log 1-on-1
                    </button>
                  )}
                  <button className="hq-btn-profile" onClick={() => onViewProfile(emp.id)}>
                    Profile →
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Toolbar ── */}
      <div className="hq-toolbar">
        <input
          className="hq-search"
          placeholder="Search team..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <div className="hq-sort">
          {['risk', 'name', 'streak'].map(s => (
            <button key={s} className={`hq-sort-btn ${sortBy === s ? 'active' : ''}`} onClick={() => setSortBy(s)}>
              {s === 'risk' ? 'Risk' : s === 'name' ? 'Name' : 'Streak'}
            </button>
          ))}
        </div>
        {filterStatus !== 'all' && (
          <button className="hq-filter-clear" onClick={() => setFilterStatus('all')}>Clear ✕</button>
        )}
      </div>

      {/* ── Employee cards ── */}
      <div className="hq-list">
        {filtered.map(emp => {
          const streak = emp.streak
          const milestone = nextMilestone(streak)
          const isExpanded = expandedId === emp.id
          const empCoaching = coachingLogs.filter(c => c.employee_id === emp.id)
          return (
            <div key={emp.id} className={`hq-card ${emp.color}`}>
              <div className="hq-card-main" onClick={() => setExpandedId(isExpanded ? null : emp.id)}>
                <div className={`hq-card-dot ${emp.color}`} />
                <div className="hq-card-info">
                  <span className="hq-card-name">{emp.name}</span>
                  <div className="hq-card-tags">
                    {emp.attPts > 0 && (
                      <span className={`hq-tag ${emp.attColor}`}>Att: {emp.attPts}pts</span>
                    )}
                    {emp.safetyMax > 0 && (
                      <span className={`hq-tag ${emp.safetyColor}`}>Safety: {emp.safetyMax}/3</span>
                    )}
                    {emp.patterns.length > 0 && (
                      <span className="hq-tag orange">⚠ Pattern</span>
                    )}
                    {emp.myWins.length > 0 && (
                      <span className="hq-tag win">🏆 {emp.myWins.length} win{emp.myWins.length > 1 ? 's' : ''}</span>
                    )}
                  </div>
                </div>
                <div className="hq-card-streak">
                  <span className={`hq-streak-val ${streak <= 7 ? 'low' : streak >= 30 ? 'high' : ''}`}>
                    {streakLabel(streak)}
                  </span>
                  {milestone && streak !== Infinity && (
                    <span className="hq-streak-milestone">{milestone - streak}d to {milestone}d</span>
                  )}
                </div>
                <div className="hq-card-actions" onClick={e => e.stopPropagation()}>
                  {isManager && (
                    <>
                      <button className="hq-btn-win" onClick={() => setWinModal(emp.id)} title="Log a win">🏆</button>
                      <button className="hq-btn-coach" onClick={() => openCoachModal(emp, 'manual', `1-on-1 with ${emp.name}`)}>1-on-1</button>
                    </>
                  )}
                  <button className="hq-btn-profile" onClick={() => onViewProfile(emp.id)}>Profile</button>
                  <span className={`expand-icon ${isExpanded ? 'open' : ''}`}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="6 9 12 15 18 9"/>
                    </svg>
                  </span>
                </div>
              </div>

              {isExpanded && (
                <div className="hq-card-detail">
                  {/* Patterns */}
                  {emp.patterns.length > 0 && (
                    <div className="hq-detail-section">
                      <span className="hq-detail-label">⚠ Patterns Detected</span>
                      {emp.patterns.map((p, i) => (
                        <div key={i} className="hq-pattern-flag">{p}</div>
                      ))}
                    </div>
                  )}

                  {/* Open coaching tasks */}
                  {empCoaching.filter(c => !c.completed_at).length > 0 && (
                    <div className="hq-detail-section">
                      <span className="hq-detail-label">Open Coaching</span>
                      {empCoaching.filter(c => !c.completed_at).map(c => (
                        <div key={c.id} className="hq-coaching-item">
                          <div className="hq-coaching-item-info">
                            <span className="hq-coaching-title">{c.title}</span>
                            <span className="hq-coaching-date">{c.created_at?.slice(0, 10)}</span>
                            {c.action_required && <span className="hq-coaching-action">Action: {c.action_required}</span>}
                            {c.follow_up_date && <span className="hq-coaching-followup">Follow-up: {c.follow_up_date}</span>}
                          </div>
                          {isManager && (
                            <button className="hq-btn-resolve" onClick={() => resolveCoaching(c.id)}>✓ Resolved</button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Wins */}
                  {emp.myWins.length > 0 && (
                    <div className="hq-detail-section">
                      <span className="hq-detail-label">Recent Wins</span>
                      {emp.myWins.slice(0, 3).map(w => (
                        <div key={w.id} className="hq-win-item">
                          <span className="hq-win-title">🏆 {w.title}</span>
                          <span className="hq-win-date">{w.date}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <button className="hq-view-profile-btn" onClick={() => onViewProfile(emp.id)}>
                    View Full Profile →
                  </button>
                </div>
              )}
            </div>
          )
        })}
        {filtered.length === 0 && (
          <div className="hq-empty">No team members match the current filter.</div>
        )}
      </div>

      {/* ── Log 1-on-1 Modal ── */}
      {coachModal && (
        <div className="modal-overlay" onClick={() => setCoachModal(null)}>
          <div className="modal" style={{ maxWidth: 460 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Log 1-on-1</h2>
              <button className="modal-close" onClick={() => setCoachModal(null)}>✕</button>
            </div>
            <form onSubmit={saveCoaching}>
              <div className="modal-body">
                <p style={{ fontSize: 14, color: 'var(--gray-600)', marginBottom: 12 }}>
                  With: <strong>{coachModal.employeeName}</strong>
                </p>
                <label className="field-label">What was discussed</label>
                <textarea
                  className="field-input"
                  rows={3}
                  value={coachOutcome}
                  onChange={e => setCoachOutcome(e.target.value)}
                  placeholder="Summary of the conversation..."
                />
                <label className="field-label">Action required from employee</label>
                <input
                  className="field-input"
                  value={coachAction}
                  onChange={e => setCoachAction(e.target.value)}
                  placeholder="What they agreed to do..."
                />
                <label className="field-label">Follow-up date (optional)</label>
                <input
                  className="field-input"
                  type="date"
                  value={coachFollowUp}
                  onChange={e => setCoachFollowUp(e.target.value)}
                />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-cancel" onClick={() => setCoachModal(null)}>Cancel</button>
                <button type="submit" className="btn-confirm">Save</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Log Win Modal ── */}
      {winModal && (
        <div className="modal-overlay" onClick={() => setWinModal(null)}>
          <div className="modal" style={{ maxWidth: 400 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Log a Win 🏆</h2>
              <button className="modal-close" onClick={() => setWinModal(null)}>✕</button>
            </div>
            <form onSubmit={saveWin}>
              <div className="modal-body">
                <p style={{ fontSize: 14, color: 'var(--gray-600)', marginBottom: 12 }}>
                  For: <strong>{employees.find(e => e.id === winModal)?.name}</strong>
                </p>
                <label className="field-label">What they did</label>
                <input
                  className="field-input"
                  value={winTitle}
                  onChange={e => setWinTitle(e.target.value)}
                  placeholder="e.g. Best AJS week of the month, Google review..."
                  autoFocus
                />
                <label className="field-label">Notes (optional)</label>
                <input
                  className="field-input"
                  value={winNote}
                  onChange={e => setWinNote(e.target.value)}
                  placeholder="Any extra detail..."
                />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-cancel" onClick={() => setWinModal(null)}>Cancel</button>
                <button type="submit" className="btn-confirm" disabled={!winTitle.trim()}>Save Win</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
