import React, { useState, useEffect, useMemo, useRef } from 'react'
import { toastError } from '../toast'
import { OUTCOME_LABEL } from '../pdLogic'
import { supabase } from '../supabase'
import { denverToday } from '../dates'
import { uid } from '../store'
import { linkTaskMembers, taskStats, linkLeaderboard, leaderRow, RES_AJS_STANDARD, mergeLeaderEntries, ATT_TYPES, attColor, attPoints } from '../hqLogic'
import { fetchLatestLeaderboard, syncedAgo } from '../leaderboardData'
import { LbSyncBadge } from './LbParts'
import { syncStatus } from '../lbLogic'
import './Profile.css'

const CLIP_LABELS = {
  seatbelt: 'Seatbelt Violation',
  distracted: 'Distracted Driving',
  backing: 'Backing Without a Spotter',
}
const SAFETY_TERMINATION = 3

function safetyColor(max) {
  if (max >= SAFETY_TERMINATION) return 'red'
  if (max === SAFETY_TERMINATION - 1) return 'yellow'
  return 'green'
}
function formatDate(str) {
  if (!str) return '—'
  const d = new Date(str + (str.length === 10 ? 'T12:00:00' : ''))
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}
function daysSince(dateStr) {
  if (!dateStr) return null
  return Math.floor((Date.now() - new Date(dateStr + 'T12:00:00')) / 86400000)
}

export default function Profile({ employeeId, isManager, onBack, board }) {
  const [attMember, setAttMember] = useState(null)
  const [attIncidents, setAttIncidents] = useState([])
  const [safetyMember, setSafetyMember] = useState(null)
  const [safetyIncidents, setSafetyIncidents] = useState([])
  const [profile, setProfile] = useState(null)
  const [coachingLogs, setCoachingLogs] = useState([])
  const [wins, setWins] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [scenarios, setScenarios] = useState([]) // this person's past scenarios as the trainee, with the manager's answer
  const loadSeq = useRef(0) // only the newest load may write state (tap A then B quickly)

  // Edit profile state
  const [editMode, setEditMode] = useState(false)
  const [editRole, setEditRole] = useState('')
  const [editHireDate, setEditHireDate] = useState('')
  const [editNotes, setEditNotes] = useState('')

  // Add coaching state
  const [coachModal, setCoachModal] = useState(false)
  const [coachTitle, setCoachTitle] = useState('')
  const [coachOutcome, setCoachOutcome] = useState('')
  const [coachAction, setCoachAction] = useState('')
  const [coachFollowUp, setCoachFollowUp] = useState('')

  // Add win state
  const [winModal, setWinModal] = useState(false)
  const [winTitle, setWinTitle] = useState('')
  const [winNote, setWinNote] = useState('')

  const [activeTab, setActiveTab] = useState('overview') // overview | attendance | safety | coaching | wins

  useEffect(() => { if (employeeId) loadProfile() }, [employeeId])

  async function loadProfile() {
    const seq = ++loadSeq.current
    setLoading(true); setLoadError(false)
    const [
      { data: am, error: e1 }, { data: ai, error: e2 },
      { data: prof, error: e3 }, { data: cl, error: e4 }, { data: ew, error: e5 },
    ] = await Promise.all([
      supabase.from('attendance_members').select('*').eq('id', employeeId).maybeSingle(),
      supabase.from('attendance_incidents').select('*').eq('employee_id', employeeId).order('date', { ascending: false }),
      supabase.from('employee_profiles').select('*').eq('id', employeeId).maybeSingle(),
      supabase.from('coaching_logs').select('*').eq('employee_id', employeeId).order('created_at', { ascending: false }),
      supabase.from('employee_wins').select('*').eq('employee_id', employeeId).order('date', { ascending: false }),
    ])

    // The safety board may use a different id for the same person (added by hand instead of imported).
    // Match by id first, then by exact name (case-insensitive), same as HQ does.
    let sm = null
    const { data: smById } = await supabase.from('safety_members').select('*').eq('id', employeeId).maybeSingle()
    sm = smById
    if (!sm && am) {
      const { data: all } = await supabase.from('safety_members').select('*')
      sm = (all || []).find(s => s.name.trim().toLowerCase() === am.name.trim().toLowerCase()) || null
    }
    let si = []
    let siErr = null
    if (sm) {
      const { data, error } = await supabase.from('safety_incidents').select('*').eq('employee_id', sm.id).order('date', { ascending: false })
      si = data || []; siErr = error
    }
    // Scenarios (People Development) and how each went. Missing tables just mean "none yet".
    const { data: sch } = await supabase.from('scenario_schedule').select('id, date, scenario').eq('member_id', employeeId).neq('scenario', 'Morning Meeting').order('date', { ascending: false }).limit(12)
    let resRows = []
    if (sch?.length) {
      const { data: rr } = await supabase.from('scenario_results').select('schedule_id, outcome').in('schedule_id', sch.map(x => x.id))
      resRows = rr || []
    }
    if (seq !== loadSeq.current) return // a newer person was opened while this one loaded
    setScenarios((sch || []).map(x => ({ ...x, outcome: resRows.find(r => r.schedule_id === x.id)?.outcome || null })))
    // A failed query must not look like "no history": say so.
    if ([e1, e2, e3, e4, e5, siErr].some(Boolean)) { console.error([e1, e2, e3, e4, e5, siErr].filter(Boolean)); setLoadError(true) }

    setAttMember(am)
    setAttIncidents(ai || [])
    setSafetyMember(sm)
    setSafetyIncidents(si)
    setProfile(prof)
    setCoachingLogs(cl || [])
    setWins(ew || [])
    if (prof) {
      setEditRole(prof.role || '')
      setEditHireDate(prof.hire_date || '')
      setEditNotes(prof.notes || '')
    }
    setLoading(false)
  }

  const attPts = useMemo(() => attPoints(attIncidents), [attIncidents])
  const safetyMax = useMemo(() => {
    const counts = { seatbelt: 0, distracted: 0, backing: 0 }
    for (const i of safetyIncidents) if (counts[i.type] != null) counts[i.type]++
    return Math.max(0, ...Object.values(counts))
  }, [safetyIncidents])

  // Tasks from the task boards, linked by name (same rule as HQ)
  const myBoard = useMemo(() => {
    if (!attMember || !board) return { tasks: [], teams: [] }
    const truckId = board.teams.find(t => t.name === board.truckTeamName)?.id
    const boardMembers = board.members.filter(m => m.team_id !== truckId)
    const { byMember } = linkTaskMembers(boardMembers, [attMember])
    const mine = boardMembers.filter(m => byMember[m.id] === attMember.id)
    const ids = new Set(mine.map(m => m.id))
    const teamName = Object.fromEntries(board.teams.map(t => [t.id, t.name]))
    return {
      tasks: board.tasks.filter(t => ids.has(t.memberId)),
      teams: [...new Set(mine.map(m => teamName[m.team_id]))],
    }
  }, [attMember, board])
  const tStats = useMemo(() => taskStats(myBoard.tasks), [myBoard])

  const [leader, setLeader] = useState(null)
  useEffect(() => { fetchLatestLeaderboard('this_month').then(r => setLeader(r.snapshot)) }, [])
  const perf = useMemo(() => {
    if (!leader || !attMember) return null
    const entries = mergeLeaderEntries(leader.entries) // one row per person
    const { byEntry } = linkLeaderboard(entries, [attMember])
    const e = entries.filter(x => byEntry[x.serviceResourceId || `${x.firstName} ${x.lastName}`] === attMember.id)
      .sort((a, b) => (b.jobCount || 0) - (a.jobCount || 0))[0]
    return e ? leaderRow(e) : null
  }, [leader, attMember])

  // Build unified timeline
  const timeline = useMemo(() => {
    const items = [
      ...attIncidents.map(i => ({ ...i, source: 'attendance', label: ATT_TYPES[i.type]?.label || i.type, severity: ATT_TYPES[i.type]?.points >= 8 ? 'red' : ATT_TYPES[i.type]?.points >= 4 ? 'yellow' : 'neutral' })),
      ...safetyIncidents.map(i => ({ ...i, source: 'safety', label: CLIP_LABELS[i.type] || i.type, severity: 'orange' })),
      ...wins.map(w => ({ ...w, source: 'win', label: w.title, severity: 'win', date: w.date })),
      ...coachingLogs.map(c => ({ ...c, source: 'coaching', label: c.title, severity: 'coaching', date: c.created_at?.slice(0, 10) })),
    ]
    return items.sort((a, b) => new Date(b.date) - new Date(a.date))
  }, [attIncidents, safetyIncidents, wins, coachingLogs])

  async function saveProfile(e) {
    e.preventDefault()
    const row = {
      id: employeeId,
      name: attMember?.name || '',
      role: editRole.trim() || null,
      hire_date: editHireDate || null,
      notes: editNotes.trim() || null,
      updated_at: new Date().toISOString(),
    }
    const { error } = await supabase.from('employee_profiles').upsert(row)
    if (error) { console.error(error); toastError('Could not save the profile. Check your connection and try again.'); return }
    setProfile(row)
    setEditMode(false)
  }

  async function saveCoaching(e) {
    e.preventDefault()
    const id = uid()
    const row = {
      id,
      employee_id: employeeId,
      trigger: 'manual',
      title: coachTitle.trim(),
      outcome: coachOutcome.trim() || null,
      action_required: coachAction.trim() || null,
      follow_up_date: coachFollowUp || null,
    }
    const { error } = await supabase.from('coaching_logs').insert(row)
    if (error) { console.error(error); toastError('Could not save the 1-on-1. What you typed is still here: try again.'); return }
    setCoachingLogs(prev => [{ ...row, created_at: new Date().toISOString() }, ...prev])
    setCoachModal(false)
    setCoachTitle(''); setCoachOutcome(''); setCoachAction(''); setCoachFollowUp('')
  }

  async function resolveCoaching(logId) {
    const { error } = await supabase.from('coaching_logs').update({ completed_at: new Date().toISOString() }).eq('id', logId)
    if (error) { console.error(error); toastError('Could not mark that done. Try again.'); return }
    setCoachingLogs(prev => prev.map(c => c.id === logId ? { ...c, completed_at: new Date().toISOString() } : c))
  }

  async function saveWin(e) {
    e.preventDefault()
    const id = uid()
    const row = { id, employee_id: employeeId, title: winTitle.trim(), note: winNote.trim() || null, date: denverToday() }
    const { error } = await supabase.from('employee_wins').insert(row)
    if (error) { console.error(error); toastError('Could not save the win. What you typed is still here: try again.'); return }
    setWins(prev => [{ ...row, created_at: new Date().toISOString() }, ...prev])
    setWinModal(false)
    setWinTitle(''); setWinNote('')
  }

  if (loading) return (
    <div className="profile-loading" data-loading>
      <div className="loading-spinner" />
      <p>Loading profile...</p>
    </div>
  )

  if (!attMember) return (
    <div className="profile-error">
      <p>Employee not found.</p>
      <button onClick={onBack}>← Back</button>
    </div>
  )

  const ac = attColor(attPts)
  const sc = safetyColor(safetyMax)
  const overallColor = (ac === 'red' || sc === 'red') ? 'red' : (ac === 'yellow' || sc === 'yellow') ? 'yellow' : 'green'
  const hireDs = profile?.hire_date ? daysSince(profile.hire_date) : null
  const tenureLabel = hireDs == null ? null : hireDs < 30 ? `${hireDs}d` : hireDs < 365 ? `${Math.floor(hireDs / 30)}mo` : `${(hireDs / 365).toFixed(1)}yr`

  return (
    <div className="profile">
      {/* ── Back bar ── */}
      <button className="profile-back" onClick={onBack}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="15 18 9 12 15 6"/>
        </svg>
        Back to HQ
      </button>

      {/* ── Hero ── */}
      <div className={`profile-hero ${overallColor}`}>
        <div className="profile-avatar">
          {attMember.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()}
        </div>
        <div className="profile-hero-info">
          <h2 className="profile-name">{attMember.name}</h2>
          <div className="profile-meta">
            {profile?.role && <span className="profile-role">{profile.role}</span>}
            {tenureLabel && <span className="profile-tenure">Tenure: {tenureLabel}</span>}
            {profile?.hire_date && <span className="profile-hire">Hired {formatDate(profile.hire_date)}</span>}
          </div>
        </div>
        <div className="profile-hero-scores">
          <div className={`profile-score-pill ${ac}`}>Att: {attPts} {attPts === 1 ? 'pt' : 'pts'}</div>
          <div className={`profile-score-pill ${sc}`}>Safety: {safetyMax}/3</div>
          <div className={`profile-score-pill win`}><svg className="ico-trophy" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg> {wins.length}</div>
        </div>
        <div className="profile-hero-btns">
          <button className="profile-edit-btn" onClick={() => window.print()}>Print report</button>
          {isManager && (
            <button className="profile-edit-btn" onClick={() => setEditMode(true)}>Edit Profile</button>
          )}
        </div>
      </div>

      {/* Print-only report: hidden on screen, the only thing shown when printing */}
      <div className="profile-print">
        <h1>{attMember.name}: Employee Record</h1>
        <p>
          {profile?.role ? `${profile.role} · ` : ''}
          {profile?.hire_date ? `Hired ${formatDate(profile.hire_date)} · ` : ''}
          Printed {new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
        </p>
        <h2>Summary</h2>
        <p>Attendance points: {attPts} ({ac === 'red' ? 'Critical' : ac === 'yellow' ? 'Warning' : 'Good standing'})</p>
        <p>
          Unsafe driving clips:{' '}
          {Object.entries(CLIP_LABELS).map(([v, l]) => `${l} ${safetyIncidents.filter(i => i.type === v).length}/3`).join(' · ')}
        </p>
        <h2>Attendance incidents ({attIncidents.length})</h2>
        {attIncidents.length === 0 ? <p>None.</p> : (
          <table><tbody>
            {attIncidents.map(i => (
              <tr key={i.id}><td>{formatDate(i.date)}</td><td>{ATT_TYPES[i.type]?.label || i.type}</td><td>+{ATT_TYPES[i.type]?.points ?? i.points}</td><td>{i.note || ''}</td></tr>
            ))}
          </tbody></table>
        )}
        <h2>Unsafe driving clips ({safetyIncidents.length})</h2>
        {safetyIncidents.length === 0 ? <p>None.</p> : (
          <table><tbody>
            {safetyIncidents.map(i => (
              <tr key={i.id}><td>{formatDate(i.date)}</td><td>{CLIP_LABELS[i.type] || i.type}</td><td>{i.note || ''}</td></tr>
            ))}
          </tbody></table>
        )}
        <h2>Coaching conversations ({coachingLogs.length})</h2>
        {coachingLogs.length === 0 ? <p>None.</p> : coachingLogs.map(c => (
          <div key={c.id} className="print-block">
            <strong>{c.title}</strong> ({formatDate(c.created_at?.slice(0, 10))}){c.completed_at ? ', resolved' : ', open'}
            {c.outcome && <p>Discussed: {c.outcome}</p>}
            {c.action_required && <p>Agreed action: {c.action_required}</p>}
            {c.follow_up_date && <p>Follow-up: {formatDate(c.follow_up_date)}</p>}
          </div>
        ))}
      </div>

      {/* ── Tabs ── */}
      <div className="profile-tabs">
        {['overview', 'tasks', 'attendance', 'safety', 'coaching', 'wins'].map(t => (
          <button key={t} className={`profile-tab ${activeTab === t ? 'active' : ''}`} onClick={() => setActiveTab(t)}>
            {t === 'overview' && 'Overview'}
            {t === 'attendance' && `Attendance (${attIncidents.length})`}
            {t === 'safety' && `Safety (${safetyIncidents.length})`}
            {t === 'coaching' && `Coaching (${coachingLogs.length})`}
            {t === 'wins' && `Wins (${wins.length})`}
            {t === 'tasks' && `Tasks (${myBoard.tasks.length})`}
          </button>
        ))}
      </div>

      <div className="profile-body">

        {/* ── Overview tab ── */}
        {activeTab === 'overview' && (
          <div className="profile-overview">
            {/* Notes */}
            {profile?.notes && (
              <div className="profile-notes-block">
                <span className="profile-notes-label">Notes</span>
                <p className="profile-notes-text">{profile.notes}</p>
              </div>
            )}

            {perf && (
              <div className="profile-perf">
                <div className="profile-perf-head">
                  <span>This month on the leaderboard</span>
                  <span className="profile-perf-sync">synced {syncedAgo(leader.captured_at)}</span>
                </div>
                {leader?.captured_at && syncStatus(leader.captured_at).level !== 'ok' && <LbSyncBadge capturedAt={leader.captured_at} />}
                <div className="profile-perf-grid">
                  <div><b>#{perf.rank ?? '—'}</b><span>Rank</span></div>
                  <div><b>{perf.jobs}</b><span>Jobs ({perf.resJobs} res)</span></div>
                  <div><b className={perf.resJobs ? (perf.aboveStandard ? 'ok' : 'bad') : ''}>{perf.resAjs == null ? '—' : `$${Math.round(perf.resAjs)}`}</b><span>Res AJS vs ${RES_AJS_STANDARD}</span></div>
                  <div><b>{perf.truckPlus == null ? '—' : `${Math.round(perf.truckPlus * 100)}%`}</b><span>Truck+</span></div>
                  <div><b>{perf.reviews}</b><span>Google reviews</span></div>
                  <div><b>{perf.cancels}</b><span>Onsite cancels</span></div>
                </div>
              </div>
            )}

            {/* Stat cards */}
            <div className="profile-stat-grid">
              <div className={`profile-stat-card ${ac}`}>
                <span className="psc-num">{attPts}</span>
                <span className="psc-label">Attendance pts</span>
                <span className="psc-sub">{ac === 'red' ? 'Critical' : ac === 'yellow' ? 'Warning' : 'Good'}</span>
              </div>
              <div className={`profile-stat-card ${sc}`}>
                <span className="psc-num">{safetyMax}/3</span>
                <span className="psc-label">Safety max clip</span>
                <span className="psc-sub">{sc === 'red' ? 'Termination' : sc === 'yellow' ? 'Final Warning' : 'Good'}</span>
              </div>
              <div className="profile-stat-card blue">
                <span className="psc-num">{coachingLogs.filter(c => !c.completed_at).length}</span>
                <span className="psc-label">Open coaching</span>
                <span className="psc-sub">{coachingLogs.length} total</span>
              </div>
              <div className="profile-stat-card win">
                <span className="psc-num">{wins.length}</span>
                <span className="psc-label">Wins logged</span>
                <span className="psc-sub">all time</span>
              </div>
            </div>

            {loadError && <p className="profile-empty" role="alert">Some of this profile could not load, so what you see may be incomplete. Go back and open it again.</p>}
            {scenarios.length > 0 && (
              <>
                <h3 className="profile-section-title">Scenarios</h3>
                <ul className="profile-scenarios">
                  {scenarios.map(x => (
                    <li key={x.id}><span>{formatDate(x.date)}</span><b>{['BTL 3.3', 'Raffle BTL'].includes(x.scenario) ? x.scenario : `Scenario ${x.scenario}`}</b><em>{x.outcome ? OUTCOME_LABEL[x.outcome] : 'No answer yet'}</em></li>
                  ))}
                </ul>
              </>
            )}
            {/* Unified timeline */}
            <h3 className="profile-section-title">Full Timeline</h3>
            {timeline.length === 0 ? (
              <p className="profile-empty">No history yet.</p>
            ) : (
              <div className="profile-timeline">
                {timeline.map((item, idx) => (
                  <div key={item.id ?? idx} className={`ptl-item ${item.severity}`}>
                    <div className="ptl-dot" />
                    <div className="ptl-content">
                      <div className="ptl-top">
                        <span className="ptl-label">{item.label}</span>
                        <span className="ptl-source">{item.source}</span>
                        <span className="ptl-date">{formatDate(item.date)}</span>
                      </div>
                      {item.note && <span className="ptl-note">{item.note}</span>}
                      {item.outcome && <span className="ptl-note">{item.outcome}</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Attendance tab ── */}
        {activeTab === 'attendance' && (
          <div className="profile-incidents">
            <div className={`profile-inc-header ${ac}`}>
              <span>{attPts} points total</span>
              <span>{ac === 'red' ? '🔴 Critical' : ac === 'yellow' ? '🟡 Warning' : '🟢 Good Standing'}</span>
            </div>
            {attIncidents.length === 0 ? (
              <p className="profile-empty">No attendance incidents.</p>
            ) : attIncidents.map(inc => (
              <div key={inc.id} className="profile-inc-item">
                <div className="profile-inc-info">
                  <span className="profile-inc-type">{ATT_TYPES[inc.type]?.label || inc.type}</span>
                  <span className="profile-inc-date">{formatDate(inc.date)}</span>
                  {inc.note && <span className="profile-inc-note">{inc.note}</span>}
                </div>
                <span className="profile-inc-pts">+{ATT_TYPES[inc.type]?.points ?? inc.points}</span>
              </div>
            ))}
          </div>
        )}

        {/* ── Safety tab ── */}
        {activeTab === 'safety' && (
          <div className="profile-incidents">
            <div className={`profile-inc-header ${sc}`}>
              <span>Max {safetyMax}/3 clips of same type</span>
              <span>{sc === 'red' ? '🔴 Termination' : sc === 'yellow' ? '🟡 Final Warning' : '🟢 Good Standing'}</span>
            </div>
            {/* Per-type counts */}
            <div className="profile-clip-counts">
              {Object.entries(CLIP_LABELS).map(([val, label]) => {
                const count = safetyIncidents.filter(i => i.type === val).length
                const color = count >= 3 ? 'red' : count === 2 ? 'yellow' : 'green'
                return (
                  <div key={val} className={`profile-clip-count ${color}`}>
                    <span className="pcc-num">{count}/3</span>
                    <span className="pcc-label">{label}</span>
                  </div>
                )
              })}
            </div>
            {safetyIncidents.length === 0 ? (
              <p className="profile-empty">No safety incidents.</p>
            ) : safetyIncidents.map(inc => (
              <div key={inc.id} className="profile-inc-item">
                <div className="profile-inc-info">
                  <span className="profile-inc-type">{CLIP_LABELS[inc.type] || inc.type}</span>
                  <span className="profile-inc-date">{formatDate(inc.date)}</span>
                  {inc.note && <span className="profile-inc-note">{inc.note}</span>}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ── Coaching tab ── */}
        {activeTab === 'coaching' && (
          <div className="profile-coaching">
            {isManager && (
              <button className="profile-add-btn" onClick={() => setCoachModal(true)}>+ Log 1-on-1</button>
            )}
            {coachingLogs.length === 0 ? (
              <p className="profile-empty">No coaching sessions logged.</p>
            ) : coachingLogs.map(c => (
              <div key={c.id} className={`profile-coaching-item ${c.completed_at ? 'resolved' : 'open'}`}>
                <div className="pci-header">
                  <span className="pci-title">{c.title}</span>
                  <span className={`pci-status ${c.completed_at ? 'resolved' : 'open'}`}>
                    {c.completed_at ? '✓ Resolved' : 'Open'}
                  </span>
                </div>
                <span className="pci-date">{formatDate(c.created_at?.slice(0, 10))}</span>
                {c.outcome && <p className="pci-outcome">{c.outcome}</p>}
                {c.action_required && <p className="pci-action"><strong>Action:</strong> {c.action_required}</p>}
                {c.follow_up_date && <p className="pci-followup"><strong>Follow-up:</strong> {formatDate(c.follow_up_date)}</p>}
                {isManager && !c.completed_at && (
                  <button className="hq-btn-resolve" style={{ marginTop: 8 }} onClick={() => resolveCoaching(c.id)}>✓ Mark Resolved</button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* ── Wins tab ── */}
        {activeTab === 'tasks' && (
          <div className="profile-incidents">
            <div className={`profile-inc-header ${myBoard.teams.length ? 'green' : 'neutral'}`}>
              <span>{myBoard.teams.length ? myBoard.teams.join(' · ') : 'Not on a task board'}</span>
              <span>This week: {tStats.weekDone}/{tStats.weekTotal} done{tStats.weekMissed ? `, ${tStats.weekMissed} missed` : ''}</span>
            </div>
            {myBoard.tasks.length === 0 ? (
              <p className="profile-empty">No tasks assigned on the task boards.</p>
            ) : myBoard.tasks.map(t => {
              const days = (t.days || []).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()
              const done = days.filter(d => t.completions?.[d] === 'done').length
              const missed = days.filter(d => t.completions?.[d] === 'missed').length
              return (
                <div key={t.id} className="profile-inc-item">
                  <div className="profile-inc-info">
                    <span className="profile-inc-type">{t.name}</span>
                    <span className="profile-inc-date">
                      {days.length ? `${formatDate(days[0])}${days.length > 1 ? ` to ${formatDate(days[days.length - 1])}` : ''}` : 'Unscheduled'}
                      {t.priority ? ` · ${t.priority}` : ''}
                    </span>
                    {t.description && <span className="profile-inc-note">{t.description}</span>}
                  </div>
                  <span className="profile-inc-pts">{done}/{days.length}{missed ? ` · ${missed} missed` : ''}</span>
                </div>
              )
            })}
          </div>
        )}

        {activeTab === 'wins' && (
          <div className="profile-wins">
            {isManager && (
              <button className="profile-add-btn" onClick={() => setWinModal(true)}><svg className="ico-trophy" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg> Log Win</button>
            )}
            {wins.length === 0 ? (
              <p className="profile-empty">No wins logged yet. Be the first to recognize them.</p>
            ) : wins.map(w => (
              <div key={w.id} className="profile-win-item">
                <span className="pwi-title"><svg className="ico-trophy" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg> {w.title}</span>
                <span className="pwi-date">{formatDate(w.date)}</span>
                {w.note && <p className="pwi-note">{w.note}</p>}
              </div>
            ))}
          </div>
        )}

      </div>

      {/* ── Edit Profile Modal ── */}
      {editMode && (
        <div className="modal-overlay" onClick={() => setEditMode(false)}>
          <div className="modal" style={{ maxWidth: 420 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Edit Profile</h2>
              <button className="modal-close" onClick={() => setEditMode(false)}>✕</button>
            </div>
            <form onSubmit={saveProfile}>
              <div className="modal-body">
                <label className="field-label">Role / Title</label>
                <input className="field-input" value={editRole} onChange={e => setEditRole(e.target.value)} placeholder="e.g. Crew Leader" />
                <label className="field-label">Hire Date</label>
                <input className="field-input" type="date" value={editHireDate} onChange={e => setEditHireDate(e.target.value)} />
                <label className="field-label">Notes</label>
                <textarea className="field-input" rows={3} value={editNotes} onChange={e => setEditNotes(e.target.value)} placeholder="Private manager notes..." />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-cancel" onClick={() => setEditMode(false)}>Cancel</button>
                <button type="submit" className="btn-confirm">Save</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Log 1-on-1 Modal ── */}
      {coachModal && (
        <div className="modal-overlay" onClick={() => setCoachModal(false)}>
          <div className="modal" style={{ maxWidth: 460 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Log 1-on-1</h2>
              <button className="modal-close" onClick={() => setCoachModal(false)}>✕</button>
            </div>
            <form onSubmit={saveCoaching}>
              <div className="modal-body">
                <label className="field-label">Title</label>
                <input className="field-input" value={coachTitle} onChange={e => setCoachTitle(e.target.value)} placeholder="e.g. Attendance check-in" autoFocus />
                <label className="field-label">What was discussed</label>
                <textarea className="field-input" rows={3} value={coachOutcome} onChange={e => setCoachOutcome(e.target.value)} placeholder="Summary of the conversation..." />
                <label className="field-label">Action required</label>
                <input className="field-input" value={coachAction} onChange={e => setCoachAction(e.target.value)} placeholder="What they agreed to do..." />
                <label className="field-label">Follow-up date (optional)</label>
                <input className="field-input" type="date" value={coachFollowUp} onChange={e => setCoachFollowUp(e.target.value)} />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-cancel" onClick={() => setCoachModal(false)}>Cancel</button>
                <button type="submit" className="btn-confirm" disabled={!coachTitle.trim()}>Save</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Log Win Modal ── */}
      {winModal && (
        <div className="modal-overlay" onClick={() => setWinModal(false)}>
          <div className="modal" style={{ maxWidth: 400 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Log a Win</h2>
              <button className="modal-close" onClick={() => setWinModal(false)}>✕</button>
            </div>
            <form onSubmit={saveWin}>
              <div className="modal-body">
                <label className="field-label">What they did</label>
                <input className="field-input" value={winTitle} onChange={e => setWinTitle(e.target.value)} placeholder="e.g. Best AJS week of the month" autoFocus />
                <label className="field-label">Notes (optional)</label>
                <input className="field-input" value={winNote} onChange={e => setWinNote(e.target.value)} placeholder="Any extra detail..." />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-cancel" onClick={() => setWinModal(false)}>Cancel</button>
                <button type="submit" className="btn-confirm" disabled={!winTitle.trim()}>Save Win</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
