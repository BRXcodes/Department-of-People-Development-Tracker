import React, { useState, useEffect, useMemo } from 'react'
import { supabase } from '../supabase'
import { uid } from '../store'
import Spark from './Spark'
import Insights from './Insights'
import HQHero, { CountUp } from './HQHero'
import { fetchLatestLeaderboard } from '../leaderboardData'
import {
  ATT_TYPES, CLIP_TYPES, attPoints, clipCounts, clipMax, attColor, clipColor, worstColor,
  riskScore, streakDays, nextMilestone, riskNotes, detectPatterns, monthlyBuckets,
  matchSafetyMember, daysSince, daysUntil, toDayStr, todayStart, CLIP_LIMIT, initials,
  linkTaskMembers, taskStats, linkLeaderboard, leaderRow, RES_AJS_STANDARD, ajsGapText, mergeLeaderEntries,
} from '../hqLogic'
import './HQ.css'

const RANK = { red: 0, yellow: 1, green: 2 }

function streakLabel(days) {
  if (days === Infinity) return 'Clean record'
  if (days === 0) return 'Incident today'
  return `${days}d clean`
}

function dueLabel(days) {
  if (days < 0) return `Overdue ${-days}d`
  if (days === 0) return 'Due today'
  return `Due in ${days}d`
}

export default function HQ({ isManager, onViewProfile, board }) {
  const [attMembers, setAttMembers] = useState([])
  const [attIncidents, setAttIncidents] = useState([])
  const [safetyMembers, setSafetyMembers] = useState([])
  const [safetyIncidents, setSafetyIncidents] = useState([])
  const [coachingLogs, setCoachingLogs] = useState([])
  const [wins, setWins] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)

  const [filter, setFilter] = useState('all') // all | red | yellow | green | coaching | patterns
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState('risk') // risk | name | streak
  const [expandedId, setExpandedId] = useState(null)
  const [showInsights, setShowInsights] = useState(false)

  const [coachModal, setCoachModal] = useState(null) // { emp, title }
  const [coachOutcome, setCoachOutcome] = useState('')
  const [coachAction, setCoachAction] = useState('')
  const [coachFollowUp, setCoachFollowUp] = useState('')

  const [winModal, setWinModal] = useState(null) // emp
  const [winTitle, setWinTitle] = useState('')
  const [winNote, setWinNote] = useState('')

  const [quick, setQuick] = useState(null) // { emp, kind: 'attendance' | 'safety' }
  const [qType, setQType] = useState('late')
  const [qDate, setQDate] = useState(() => toDayStr(todayStart()))
  const [qNote, setQNote] = useState('')
  const [qError, setQError] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => { loadAll() }, [])

  // Latest synced leaderboard (optional: HQ works without it)
  const [leader, setLeader] = useState(null)
  useEffect(() => { fetchLatestLeaderboard('this_month').then(r => setLeader(r.snapshot)) }, [])
  const perfById = useMemo(() => {
    if (!leader) return {}
    const entries = mergeLeaderEntries(leader.entries) // one row per person
    const { byEntry } = linkLeaderboard(entries, attMembers)
    const out = {}
    for (const e of entries) {
      const id = byEntry[e.serviceResourceId || `${e.firstName} ${e.lastName}`]
      // Two rows that clean to different names can still link to one person: keep the bigger one.
      if (id && (!out[id] || (e.jobCount || 0) > out[id].jobs)) out[id] = leaderRow(e)
    }
    return out
  }, [leader, attMembers])

  async function loadAll() {
    setLoading(true)
    setLoadError(null)
    const results = await Promise.all([
      supabase.from('attendance_members').select('*').order('name'),
      supabase.from('attendance_incidents').select('*'),
      supabase.from('safety_members').select('*').order('name'),
      supabase.from('safety_incidents').select('*'),
      supabase.from('coaching_logs').select('*').order('created_at', { ascending: false }),
      supabase.from('employee_wins').select('*').order('date', { ascending: false }),
    ])
    const [am, ai, sm, si, cl, ew] = results
    // Attendance + safety are required. HQ tables are optional until the SQL has been run.
    const hardErr = [am, ai, sm, si].find(r => r.error)
    const hqErr = [cl, ew].find(r => r.error)
    if (hardErr) setLoadError(`Could not load team data: ${hardErr.error.message}`)
    else if (hqErr) setLoadError('Coaching and wins tables are missing. Run supabase/hq_tables.sql in the Supabase SQL editor.')
    setAttMembers(am.data || [])
    setAttIncidents(ai.data || [])
    setSafetyMembers(sm.data || [])
    setSafetyIncidents(si.data || [])
    setCoachingLogs(cl.data || [])
    setWins(ew.data || [])
    setLoading(false)
  }

  // Task boards (Operations, People Development...) list people by first name. Link them to Attendance.
  const taskLink = useMemo(() => {
    const truckId = board?.teams.find(t => t.name === board.truckTeamName)?.id
    const boardMembers = (board?.members || []).filter(m => m.team_id !== truckId)
    const teamName = Object.fromEntries((board?.teams || []).map(t => [t.id, t.name]))
    const { byMember, unlinked } = linkTaskMembers(boardMembers, attMembers)
    const byAtt = {} // attId -> { tasks: [], teams: Set }
    for (const m of boardMembers) {
      const attId = byMember[m.id]
      if (!attId) continue
      byAtt[attId] ||= { tasks: [], teams: new Set() }
      byAtt[attId].teams.add(teamName[m.team_id])
      byAtt[attId].tasks.push(...(board.tasks || []).filter(t => t.memberId === m.id))
    }
    return { byAtt, unlinked }
  }, [board, attMembers])

  const employees = useMemo(() => {
    return attMembers.map(am => {
      const myAtt = attIncidents.filter(i => i.employee_id === am.id)
      const sm = matchSafetyMember(am, safetyMembers)
      const mySafety = sm ? safetyIncidents.filter(i => i.employee_id === sm.id) : []
      const pts = attPoints(myAtt)
      const counts = clipCounts(mySafety)
      const maxClip = clipMax(mySafety)
      const ac = attColor(pts)
      const sc = clipColor(maxClip)
      const myCoaching = coachingLogs.filter(c => c.employee_id === am.id)
      return {
        id: am.id,
        name: am.name,
        safetyId: sm?.id ?? null,
        attPts: pts,
        counts,
        maxClip,
        attColor: ac,
        safetyColor: sc,
        color: worstColor(ac, sc),
        score: riskScore(pts, maxClip),
        streak: streakDays([...myAtt, ...mySafety]),
        patterns: detectPatterns(myAtt),
        risk: riskNotes(pts, counts),
        trend: monthlyBuckets([...myAtt, ...mySafety], 6),
        coaching: myCoaching,
        openCoaching: myCoaching.filter(c => !c.completed_at),
        lastCoaching: myCoaching.map(c => c.created_at?.slice(0, 10)).filter(Boolean).sort().pop() ?? null,
        myWins: wins.filter(w => w.employee_id === am.id),
        boardTeams: [...(taskLink.byAtt[am.id]?.teams || [])],
        tasks: taskStats(taskLink.byAtt[am.id]?.tasks || []),
      }
    })
  }, [attMembers, attIncidents, safetyMembers, safetyIncidents, coachingLogs, wins, taskLink])

  const byId = useMemo(() => Object.fromEntries(employees.map(e => [e.id, e])), [employees])

  const stats = useMemo(() => ({
    total: employees.length,
    red: employees.filter(e => e.color === 'red').length,
    yellow: employees.filter(e => e.color === 'yellow').length,
    green: employees.filter(e => e.color === 'green').length,
    coaching: employees.filter(e => e.openCoaching.length > 0).length,
    patterns: employees.filter(e => e.patterns.length > 0).length,
  }), [employees])

  // Morning brief: everything that needs a decision today.
  const brief = useMemo(() => {
    const followUps = coachingLogs
      .filter(c => !c.completed_at && c.follow_up_date && daysUntil(c.follow_up_date) <= 3 && byId[c.employee_id])
      .map(c => ({ log: c, emp: byId[c.employee_id], days: daysUntil(c.follow_up_date) }))
      .sort((a, b) => a.days - b.days)

    const nearLimit = employees
      .filter(e => e.risk.length > 0)
      .sort((a, b) => b.score - a.score)

    const stale = employees
      .filter(e => e.color !== 'green')
      .map(e => ({ emp: e, days: e.lastCoaching ? daysSince(e.lastCoaching) : null }))
      .filter(x => x.days === null || x.days >= 30)
      .sort((a, b) => (b.days ?? 9999) - (a.days ?? 9999))

    const recognize = employees
      .filter(e => e.streak !== Infinity && e.streak >= 30 && !e.myWins.some(w => daysSince(w.date) <= 30))
      .sort((a, b) => b.streak - a.streak)

    const missedTasks = employees
      .filter(e => e.tasks.missed30 > 0)
      .sort((a, b) => b.tasks.missed30 - a.tasks.missed30)

    const dueToday = employees
      .filter(e => e.tasks.dueToday.some(d => !d.done))
      .map(e => ({ emp: e, open: e.tasks.dueToday.filter(d => !d.done) }))

    const belowAjs = employees
      .map(e => ({ emp: e, perf: perfById[e.id] }))
      .filter(x => x.perf && x.perf.resJobs > 0 && !x.perf.aboveStandard)
      .sort((a, b) => a.perf.resAjs - b.perf.resAjs)

    return { followUps, nearLimit, stale, recognize, missedTasks, dueToday, belowAjs }
  }, [employees, coachingLogs, byId, perfById])

  const filtered = useMemo(() => {
    return employees
      .filter(e => {
        if (filter === 'red' || filter === 'yellow' || filter === 'green') return e.color === filter
        if (filter === 'coaching') return e.openCoaching.length > 0
        if (filter === 'patterns') return e.patterns.length > 0
        return true
      })
      .filter(e => e.name.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name)
        if (sortBy === 'streak') {
          if (a.streak === b.streak) return a.name.localeCompare(b.name)
          return b.streak - a.streak // Infinity sorts first
        }
        return RANK[a.color] - RANK[b.color] || b.score - a.score || a.name.localeCompare(b.name)
      })
  }, [employees, filter, search, sortBy])

  function toggleFilter(f) { setFilter(cur => (cur === f ? 'all' : f)) }

  // ---------- actions ----------
  function openCoach(emp, title) {
    setCoachModal({ emp, title: title || `1-on-1 with ${emp.name}` })
    setCoachOutcome(''); setCoachAction(''); setCoachFollowUp('')
  }

  async function saveCoaching(e) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    const row = {
      id: uid(),
      employee_id: coachModal.emp.id,
      trigger: 'manual',
      title: coachModal.title.trim() || '1-on-1',
      outcome: coachOutcome.trim() || null,
      action_required: coachAction.trim() || null,
      follow_up_date: coachFollowUp || null,
    }
    const { error } = await supabase.from('coaching_logs').insert(row)
    setSaving(false)
    if (error) { console.error(error); alert('Could not save. Have you run supabase/hq_tables.sql?'); return }
    setCoachingLogs(prev => [{ ...row, created_at: new Date().toISOString() }, ...prev])
    setCoachModal(null)
  }

  async function resolveCoaching(logId) {
    const completed_at = new Date().toISOString()
    const { error } = await supabase.from('coaching_logs').update({ completed_at }).eq('id', logId)
    if (error) { console.error(error); return }
    setCoachingLogs(prev => prev.map(c => (c.id === logId ? { ...c, completed_at } : c)))
  }

  function openWin(emp, title = '') {
    setWinModal(emp); setWinTitle(title); setWinNote('')
  }

  async function saveWin(e) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    const row = {
      id: uid(),
      employee_id: winModal.id,
      title: winTitle.trim(),
      note: winNote.trim() || null,
      date: toDayStr(todayStart()),
    }
    const { error } = await supabase.from('employee_wins').insert(row)
    setSaving(false)
    if (error) { console.error(error); alert('Could not save. Have you run supabase/hq_tables.sql?'); return }
    setWins(prev => [{ ...row, created_at: new Date().toISOString() }, ...prev])
    setWinModal(null)
  }

  function openQuick(emp, kind) {
    setQuick({ emp, kind })
    setQType(kind === 'attendance' ? 'late' : 'seatbelt')
    setQDate(toDayStr(todayStart()))
    setQNote('')
    setQError(null)
  }

  async function submitQuick(e) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    setQError(null)
    const { emp, kind } = quick
    try {
      if (kind === 'attendance') {
        const row = {
          id: uid(), employee_id: emp.id, type: qType, points: ATT_TYPES[qType].points,
          note: qNote.trim() || null, date: qDate,
        }
        const { error } = await supabase.from('attendance_incidents').insert(row)
        if (error) throw error
        setAttIncidents(prev => [{ ...row, created_at: new Date().toISOString() }, ...prev])
      } else {
        let sid = emp.safetyId
        if (!sid) {
          // First clip for someone not on the safety board yet: add them, reusing their attendance id.
          const { error: mErr } = await supabase.from('safety_members').insert({ id: emp.id, name: emp.name })
          if (mErr) throw mErr
          setSafetyMembers(prev => [...prev, { id: emp.id, name: emp.name }])
          sid = emp.id
        }
        const row = { id: uid(), employee_id: sid, type: qType, note: qNote.trim() || null, date: qDate }
        const { error } = await supabase.from('safety_incidents').insert(row)
        if (error) throw error
        setSafetyIncidents(prev => [{ ...row, created_at: new Date().toISOString() }, ...prev])
      }
      setQuick(null)
    } catch (err) {
      console.error(err)
      setQError(err.message || 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="hq-loading">
        <div className="loading-spinner" />
        <p>Loading HQ...</p>
      </div>
    )
  }

  const briefEmpty = !brief.followUps.length && !brief.nearLimit.length && !brief.stale.length && !brief.recognize.length && !brief.missedTasks.length && !brief.dueToday.length && !brief.belowAjs.length

  return (
    <div className="hq">
      <HQHero
        stats={stats}
        actionCount={new Set([
          ...brief.nearLimit.map(e => e.id),
          ...brief.stale.map(x => x.emp.id),
          ...brief.followUps.map(x => x.emp.id),
        ]).size}
        followUpsDue={brief.followUps.filter(x => x.days <= 0).length}
        showInsights={showInsights}
        onToggleInsights={() => setShowInsights(v => !v)}
      />

      {loadError && <div className="hq-banner">{loadError}</div>}

      <div className="hq-stats">
        {[
          ['red', 'Critical'], ['yellow', 'Warning'], ['green', 'Good Standing'],
          ['coaching', 'Open Coaching'], ['patterns', 'Patterns'],
        ].map(([key, label]) => (
          <button
            key={key}
            className={`hq-stat ${key} ${filter === key ? 'selected' : ''}`}
            onClick={() => toggleFilter(key)}
          >
            <span className="hq-stat-num"><CountUp value={stats[key]} /></span>
            <span className="hq-stat-label">{label}</span>
          </button>
        ))}
      </div>

      {showInsights && (
        <Insights
          employees={employees}
          attIncidents={attIncidents}
          safetyIncidents={safetyIncidents}
        />
      )}

      {/* ---------- Morning brief ---------- */}
      <div className="hq-section">
        <h3 className="hq-section-title">Today's brief</h3>
        {briefEmpty ? (
          <div className="hq-brief-clear">Nothing needs action today.</div>
        ) : (
          <div className="hq-brief">
            <BriefCard title="Follow-ups due" tone="blue" items={brief.followUps} render={x => (
              <BriefRow
                key={x.log.id}
                name={x.emp.name}
                detail={`${x.log.title} · ${dueLabel(x.days)}`}
                urgent={x.days < 0}
                actions={isManager && <button className="hq-mini ok" onClick={() => resolveCoaching(x.log.id)}>Resolve</button>}
                onOpen={() => onViewProfile(x.emp.id)}
              />
            )} />
            <BriefCard title="One step from the line" tone="red" items={brief.nearLimit} render={e => (
              <BriefRow
                key={e.id}
                name={e.name}
                detail={e.risk.join(' · ')}
                urgent
                actions={isManager && <button className="hq-mini" onClick={() => openCoach(e, `Warning conversation with ${e.name}`)}>1-on-1</button>}
                onOpen={() => onViewProfile(e.id)}
              />
            )} />
            <BriefCard title="Missed tasks, last 30 days" tone="red" items={brief.missedTasks} render={e => (
              <BriefRow
                key={e.id}
                name={e.name}
                detail={`${e.tasks.missed30} marked missed · ${e.boardTeams.join(', ')}`}
                urgent
                actions={isManager && <button className="hq-mini" onClick={() => openCoach(e, `Missed tasks with ${e.name}`)}>1-on-1</button>}
                onOpen={() => onViewProfile(e.id)}
              />
            )} />
            <BriefCard title={`Below $${RES_AJS_STANDARD} res AJS this month`} tone="yellow" items={brief.belowAjs} render={x => (
              <BriefRow
                key={x.emp.id}
                name={x.emp.name}
                detail={`$${Math.round(x.perf.resAjs)} avg over ${x.perf.resJobs} res jobs · ${ajsGapText(x.perf)}`}
                onOpen={() => onViewProfile(x.emp.id)}
              />
            )} />
            <BriefCard title="Tasks due today" tone="blue" items={brief.dueToday} render={x => (
              <BriefRow
                key={x.emp.id}
                name={x.emp.name}
                detail={x.open.map(d => d.task.name).join(', ')}
                onOpen={() => onViewProfile(x.emp.id)}
              />
            )} />
            <BriefCard title="No recent 1-on-1" tone="yellow" items={brief.stale} render={x => (
              <BriefRow
                key={x.emp.id}
                name={x.emp.name}
                detail={x.days === null ? `${x.emp.color === 'red' ? 'Critical' : 'Warning'} · never coached` : `${x.emp.color === 'red' ? 'Critical' : 'Warning'} · ${x.days}d since last`}
                actions={isManager && <button className="hq-mini" onClick={() => openCoach(x.emp)}>1-on-1</button>}
                onOpen={() => onViewProfile(x.emp.id)}
              />
            )} />
            <BriefCard title="Worth recognizing" tone="green" items={brief.recognize} render={e => (
              <BriefRow
                key={e.id}
                name={e.name}
                detail={`${e.streak} days clean, no win logged in 30d`}
                actions={isManager && <button className="hq-mini ok" onClick={() => openWin(e, `${e.streak} days incident-free`)}><svg className="ico-trophy" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg> Recognize</button>}
                onOpen={() => onViewProfile(e.id)}
              />
            )} />
          </div>
        )}
      </div>

      {isManager && taskLink.unlinked.length > 0 && (
        <div className="hq-note">
          Not linked to anyone on Attendance (their tasks don't show in HQ):{' '}
          {taskLink.unlinked.map(u => `${u.member.name}${u.reason === 'ambiguous' ? ` (could be ${u.candidates.join(' or ')})` : ''}`).join(', ')}
        </div>
      )}

      {/* ---------- Roster ---------- */}
      <div className="hq-toolbar">
        <input
          className="hq-search"
          placeholder="Search team..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <div className="hq-sort">
          {[['risk', 'Risk'], ['name', 'Name'], ['streak', 'Streak']].map(([k, l]) => (
            <button key={k} className={`hq-sort-btn ${sortBy === k ? 'active' : ''}`} onClick={() => setSortBy(k)}>{l}</button>
          ))}
        </div>
        {filter !== 'all' && <button className="hq-filter-clear" onClick={() => setFilter('all')}>Clear filter ✕</button>}
      </div>

      <div className="hq-list">
        {filtered.length === 0 && (
          <div className="hq-empty">
            {employees.length === 0
              ? 'No one on the Attendance tracker yet. Add people there and they show up here.'
              : 'No one matches the current filter.'}
          </div>
        )}
        {filtered.map(emp => {
          const isExpanded = expandedId === emp.id
          const milestone = nextMilestone(emp.streak)
          return (
            <div key={emp.id} className={`hq-card ${emp.color}`}>
              <div className="hq-card-main" onClick={() => setExpandedId(isExpanded ? null : emp.id)}>
                <div className={`hq-avatar ${emp.color}`} aria-hidden="true">{initials(emp.name)}</div>
                <div className="hq-card-info">
                  <span className="hq-card-name">{emp.name}</span>
                  <div className="hq-card-tags">
                    {emp.boardTeams.map(t => <span key={t} className="hq-tag team">{t}</span>)}
                    <span className={`hq-tag ${emp.attColor}`}>Att {emp.attPts}</span>
                    {emp.tasks.weekTotal > 0 && (
                      <span className={`hq-tag ${emp.tasks.weekMissed ? 'red' : 'blue'}`}>
                        Tasks {emp.tasks.weekDone}/{emp.tasks.weekTotal} this wk
                      </span>
                    )}
                    {CLIP_TYPES.map(t => emp.counts[t.value] > 0 && (
                      <span key={t.value} className={`hq-tag ${clipColor(emp.counts[t.value])}`}>
                        {t.short} {emp.counts[t.value]}/{CLIP_LIMIT}
                      </span>
                    ))}
                    {emp.patterns.length > 0 && <span className="hq-tag orange">Pattern</span>}
                    {emp.openCoaching.length > 0 && <span className="hq-tag blue">{emp.openCoaching.length} open</span>}
                    {emp.myWins.length > 0 && <span className="hq-tag win"><svg className="ico-trophy" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg> {emp.myWins.length}</span>}
                  </div>
                </div>
                <div className="hq-card-spark" title="Incidents per month, last 6 months">
                  <Spark buckets={emp.trend} color={emp.color === 'green' ? 'var(--green)' : emp.color === 'yellow' ? '#F59E0B' : '#EF4444'} />
                </div>
                <div className="hq-card-streak">
                  <span className={`hq-streak-val ${emp.streak !== Infinity && emp.streak <= 7 ? 'low' : emp.streak === Infinity || emp.streak >= 30 ? 'high' : ''}`}>
                    {streakLabel(emp.streak)}
                  </span>
                  {milestone && <span className="hq-streak-milestone">{milestone - emp.streak}d to {milestone}d</span>}
                </div>
                <span className={`expand-icon ${isExpanded ? 'open' : ''}`}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </span>
              </div>

              {isExpanded && (
                <div className="hq-card-detail">
                  <div className="hq-quick-row">
                    {isManager && (
                      <>
                        <button className="hq-mini" onClick={() => openQuick(emp, 'attendance')}>+ Attendance</button>
                        <button className="hq-mini" onClick={() => openQuick(emp, 'safety')}>+ Unsafe clip</button>
                        <button className="hq-mini" onClick={() => openCoach(emp)}>+ 1-on-1</button>
                        <button className="hq-mini ok" onClick={() => openWin(emp)}><svg className="ico-trophy" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg> Win</button>
                      </>
                    )}
                    <button className="hq-mini primary" onClick={() => onViewProfile(emp.id)}>Full profile →</button>
                  </div>

                  {emp.risk.length > 0 && (
                    <div className="hq-detail-section">
                      <span className="hq-detail-label">Close to the line</span>
                      {emp.risk.map((r, i) => <div key={i} className="hq-risk-flag">{r}</div>)}
                    </div>
                  )}
                  {emp.patterns.length > 0 && (
                    <div className="hq-detail-section">
                      <span className="hq-detail-label">Patterns</span>
                      {emp.patterns.map((p, i) => <div key={i} className="hq-pattern-flag">{p}</div>)}
                    </div>
                  )}
                  {emp.openCoaching.length > 0 && (
                    <div className="hq-detail-section">
                      <span className="hq-detail-label">Open coaching</span>
                      {emp.openCoaching.map(c => (
                        <div key={c.id} className="hq-coaching-item">
                          <div className="hq-coaching-item-info">
                            <span className="hq-coaching-title">{c.title}</span>
                            <span className="hq-coaching-date">{c.created_at?.slice(0, 10)}</span>
                            {c.action_required && <span className="hq-coaching-action">Action: {c.action_required}</span>}
                            {c.follow_up_date && <span className="hq-coaching-followup">Follow-up: {c.follow_up_date}</span>}
                          </div>
                          {isManager && <button className="hq-mini ok" onClick={() => resolveCoaching(c.id)}>Resolve</button>}
                        </div>
                      ))}
                    </div>
                  )}
                  {emp.myWins.length > 0 && (
                    <div className="hq-detail-section">
                      <span className="hq-detail-label">Recent wins</span>
                      {emp.myWins.slice(0, 3).map(w => (
                        <div key={w.id} className="hq-win-item">
                          <span className="hq-win-title"><svg className="ico-trophy" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg> {w.title}</span>
                          <span className="hq-win-date">{w.date}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* ---------- Quick log (attendance / clip) ---------- */}
      {quick && (
        <div className="modal-overlay" onClick={() => setQuick(null)}>
          <div className="modal" style={{ maxWidth: 420 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{quick.kind === 'attendance' ? 'Log Attendance Incident' : 'Log Unsafe Driving Clip'}</h2>
              <button className="modal-close" onClick={() => setQuick(null)}>✕</button>
            </div>
            <form onSubmit={submitQuick}>
              <div className="modal-body">
                <p style={{ fontSize: 14, color: 'var(--gray-600)', marginBottom: 4 }}>
                  For: <strong>{quick.emp.name}</strong>
                </p>
                <label className="field-label">Type</label>
                <div className="hq-type-grid">
                  {quick.kind === 'attendance'
                    ? Object.entries(ATT_TYPES).map(([val, t]) => (
                        <button key={val} type="button" className={`hq-type-btn ${qType === val ? 'selected' : ''}`} onClick={() => setQType(val)}>
                          <span>{t.label}</span><span className="hq-type-pts">+{t.points}</span>
                        </button>
                      ))
                    : CLIP_TYPES.map(t => (
                        <button key={t.value} type="button" className={`hq-type-btn ${qType === t.value ? 'selected' : ''}`} onClick={() => setQType(t.value)}>
                          <span>{t.label}</span>
                          <span className="hq-type-pts">{quick.emp.counts[t.value]}/{CLIP_LIMIT}</span>
                        </button>
                      ))}
                </div>
                <label className="field-label">Date</label>
                <input className="field-input" type="date" value={qDate} onChange={e => setQDate(e.target.value)} />
                <label className="field-label">Note (optional)</label>
                <input className="field-input" value={qNote} onChange={e => setQNote(e.target.value)} placeholder="What happened..." />
                {qError && <p className="error-msg">{qError}</p>}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-cancel" onClick={() => setQuick(null)}>Cancel</button>
                <button type="submit" className="btn-confirm" disabled={saving || !qDate}>{saving ? 'Saving...' : 'Log'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ---------- 1-on-1 ---------- */}
      {coachModal && (
        <div className="modal-overlay" onClick={() => setCoachModal(null)}>
          <div className="modal" style={{ maxWidth: 460 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Log 1-on-1</h2>
              <button className="modal-close" onClick={() => setCoachModal(null)}>✕</button>
            </div>
            <form onSubmit={saveCoaching}>
              <div className="modal-body">
                <p style={{ fontSize: 14, color: 'var(--gray-600)', marginBottom: 4 }}>
                  With: <strong>{coachModal.emp.name}</strong>
                </p>
                <label className="field-label">Title</label>
                <input className="field-input" value={coachModal.title} onChange={e => setCoachModal(m => ({ ...m, title: e.target.value }))} />
                <label className="field-label">What was discussed</label>
                <textarea className="field-input" rows={3} value={coachOutcome} onChange={e => setCoachOutcome(e.target.value)} placeholder="Summary of the conversation..." autoFocus />
                <label className="field-label">What they agreed to do</label>
                <input className="field-input" value={coachAction} onChange={e => setCoachAction(e.target.value)} />
                <label className="field-label">Follow-up date (optional)</label>
                <input className="field-input" type="date" value={coachFollowUp} onChange={e => setCoachFollowUp(e.target.value)} />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-cancel" onClick={() => setCoachModal(null)}>Cancel</button>
                <button type="submit" className="btn-confirm" disabled={saving || !coachModal.title.trim()}>{saving ? 'Saving...' : 'Save'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ---------- Win ---------- */}
      {winModal && (
        <div className="modal-overlay" onClick={() => setWinModal(null)}>
          <div className="modal" style={{ maxWidth: 400 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Log a Win</h2>
              <button className="modal-close" onClick={() => setWinModal(null)}>✕</button>
            </div>
            <form onSubmit={saveWin}>
              <div className="modal-body">
                <p style={{ fontSize: 14, color: 'var(--gray-600)', marginBottom: 4 }}>
                  For: <strong>{winModal.name}</strong>
                </p>
                <label className="field-label">What they did</label>
                <input className="field-input" value={winTitle} onChange={e => setWinTitle(e.target.value)} placeholder="e.g. Best AJS week, Google review..." autoFocus />
                <label className="field-label">Notes (optional)</label>
                <input className="field-input" value={winNote} onChange={e => setWinNote(e.target.value)} />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-cancel" onClick={() => setWinModal(null)}>Cancel</button>
                <button type="submit" className="btn-confirm" disabled={saving || !winTitle.trim()}>{saving ? 'Saving...' : 'Save Win'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

const BRIEF_ICONS = {
  blue: <path d="M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" />,
  red: <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01" />,
  yellow: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  green: <path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z" />,
}

function BriefCard({ title, tone, items, render }) {
  if (!items.length) return null
  const shown = items.slice(0, 4)
  return (
    <div className={`hq-brief-card ${tone}`}>
      <div className="hq-brief-head">
        <span className="hq-brief-title">
          <span className={`hq-brief-icon ${tone}`}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">{BRIEF_ICONS[tone]}</svg>
          </span>
          {title}
        </span>
        <span className="hq-brief-count">{items.length}</span>
      </div>
      {shown.map(render)}
      {items.length > shown.length && <div className="hq-brief-more">+{items.length - shown.length} more</div>}
    </div>
  )
}

function BriefRow({ name, detail, urgent, actions, onOpen }) {
  return (
    <div className="hq-brief-row">
      <button className="hq-brief-who" onClick={onOpen}>
        <span className="hq-brief-name">{name}</span>
        <span className={`hq-brief-detail ${urgent ? 'urgent' : ''}`}>{detail}</span>
      </button>
      <div className="hq-brief-actions">{actions}</div>
    </div>
  )
}
