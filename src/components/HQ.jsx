import React, { useState, useEffect, useMemo, useRef } from 'react'
import { supabase } from '../supabase'
import { uid } from '../store'
import Spark from './Spark'
import Insights from './Insights'
import HQHero from './HQHero'
import { buildNeeds } from '../hqBrief'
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

function useMedia(query) {
  const [m, setM] = useState(() => window.matchMedia?.(query).matches ?? false)
  useEffect(() => {
    const mq = window.matchMedia?.(query)
    if (!mq) return
    const f = () => setM(mq.matches)
    f()
    mq.addEventListener('change', f)
    return () => mq.removeEventListener('change', f)
  }, [query])
  return m
}

// onGoTab is optional: when the parent passes it, "See Leaderboard" becomes a button.
export default function HQ({ isManager, onViewProfile, board, onGoTab }) {
  const [attMembers, setAttMembers] = useState([])
  const [attIncidents, setAttIncidents] = useState([])
  const [safetyMembers, setSafetyMembers] = useState([])
  const [safetyIncidents, setSafetyIncidents] = useState([])
  const [coachingLogs, setCoachingLogs] = useState([])
  const [wins, setWins] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)

  const [filter, setFilter] = useState('all') // all | attention | green
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState('risk') // risk | name | streak
  const [expandedId, setExpandedId] = useState(null)
  const [showInsights, setShowInsights] = useState(false)
  const [moreId, setMoreId] = useState(null) // row in "Needs you today" showing its extra actions
  const [needsAll, setNeedsAll] = useState(false)
  const [thanksOpen, setThanksOpen] = useState(false)
  const [thanksAll, setThanksAll] = useState(false)
  const [rosterAll, setRosterAll] = useState(false)
  const isPhone = useMedia('(max-width: 700px)')
  const needsRef = useRef(null)
  const searchRef = useRef(null)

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

    const critical = employees.filter(e => e.color === 'red').sort((a, b) => b.score - a.score)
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

    return { critical, followUps, nearLimit, stale, recognize, missedTasks, dueToday, belowAjs }
  }, [employees, coachingLogs, byId, perfById])

  const filtered = useMemo(() => {
    return employees
      .filter(e => {
        if (filter === 'attention') return e.color !== 'green'
        if (filter === 'red' || filter === 'yellow' || filter === 'green') return e.color === filter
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
    if (error) { console.error(error); alert("Couldn't save. Check your connection and try again."); return }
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
    if (error) { console.error(error); alert("Couldn't save. Check your connection and try again."); return }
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

  const needs = buildNeeds(brief)
  const needLimit = isPhone ? 5 : 8
  const needsShown = needsAll ? needs : needs.slice(0, needLimit)
  const ajsTotal = employees.filter(e => perfById[e.id]?.resJobs > 0).length
  const ajsBelow = brief.belowAjs.length
  const searching = search.trim().length > 0
  const rosterLimit = isPhone && !rosterAll && !searching ? 8 : Infinity
  const rosterShown = filtered.slice(0, rosterLimit)
  const thanksShown = thanksAll ? brief.recognize : brief.recognize.slice(0, 5)

  function findSomeone() {
    const el = searchRef.current
    if (!el) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' })
    el.focus({ preventScroll: true })
  }
  function jumpToNeeds() {
    const el = needsRef.current
    if (!el) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
    el.focus({ preventScroll: true })
  }

  const filterChips = [
    ['all', 'All', stats.total],
    ['attention', 'Needs attention', stats.red + stats.yellow],
    ['green', 'Good standing', stats.green],
  ]

  return (
    <div className="hq">
      <HQHero needCount={needs.length} onJump={jumpToNeeds} onFind={findSomeone} />

      {loadError && <div className="hq-banner">{loadError}</div>}

      <div className="hq-top">
        {/* ---------- Needs you today ---------- */}
        <section className="hq-panel hq-needs" aria-labelledby="hq-needs-h">
          <header className="hq-panel-head">
            <h3 id="hq-needs-h" ref={needsRef} tabIndex={-1} className="hq-label">Needs you today</h3>
            <span className="hq-count">{needs.length}</span>
          </header>
          {needs.length === 0 ? (
            <div className="hq-clear">
              <span className="hq-clear-ico" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
              </span>
              <div>
                <strong>Nobody needs you right now.</strong>
                {brief.recognize[0] && <span>Next: say thanks to {brief.recognize[0].name} ({brief.recognize[0].streak} days with no incidents).</span>}
              </div>
            </div>
          ) : (
            <ul className="hq-need-list">
              {needsShown.map(n => (
                <NeedRow
                  key={n.emp.id}
                  need={n}
                  maxChips={2}
                  isManager={isManager}
                  open={moreId === n.emp.id}
                  onToggle={() => setMoreId(cur => (cur === n.emp.id ? null : n.emp.id))}
                  onProfile={() => onViewProfile(n.emp.id)}
                  onResolve={resolveCoaching}
                  onCoach={openCoach}
                  onQuick={openQuick}
                  onWin={openWin}
                />
              ))}
            </ul>
          )}
          {needs.length > needLimit && (
            <button type="button" className="hq-more" onClick={() => setNeedsAll(v => !v)} aria-expanded={needsAll}>
              {needsAll ? 'Show fewer' : `Show ${needs.length - needLimit} more`}
            </button>
          )}
        </section>

        <div className="hq-side">
          {/* ---------- Team note: res AJS ---------- */}
          {ajsTotal > 0 && (
            <p className="hq-teamnote">
              {ajsBelow === 0
                ? `Everyone is at or above $${RES_AJS_STANDARD} res AJS this month`
                : `${ajsBelow} of ${ajsTotal} are under $${RES_AJS_STANDARD} res AJS this month`}
              {onGoTab
                ? <> · <button type="button" className="hq-link" onClick={() => onGoTab('leaderboard')}>See Leaderboard</button></>
                : ' · Details are on the Leaderboard'}
            </p>
          )}

          {/* ---------- Worth a thank-you ---------- */}
          {brief.recognize.length > 0 && (
            <section className="hq-panel hq-fold">
              <button type="button" className="hq-fold-head" aria-expanded={thanksOpen} aria-controls="hq-thanks" onClick={() => setThanksOpen(v => !v)}>
                <span className="hq-label">Worth a thank-you</span>
                <span className="hq-count">{brief.recognize.length}</span>
                <Chevron open={thanksOpen} />
              </button>
              {thanksOpen && (
                <div id="hq-thanks">
                  <ul className="hq-need-list">
                    {thanksShown.map(e => (
                      <li key={e.id} className="hq-need thanks">
                        <div className="hq-need-main">
                          <div className="hq-need-body">
                            <button type="button" className="hq-name" onClick={() => onViewProfile(e.id)}>{e.name}</button>
                            <span className="hq-sub">{e.streak} days with no incidents, no win logged in 30 days</span>
                          </div>
                          {isManager && (
                            <button type="button" className="hq-btn positive" aria-label={`Recognize ${e.name}`} onClick={() => openWin(e, `${e.streak} days incident-free`)}>
                              <Trophy /> Recognize
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                  {brief.recognize.length > 5 && (
                    <button type="button" className="hq-more" aria-expanded={thanksAll} onClick={() => setThanksAll(v => !v)}>
                      {thanksAll ? 'Show fewer' : `Show ${brief.recognize.length - 5} more`}
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {/* ---------- Insights ---------- */}
          <section className="hq-panel hq-fold">
            <button type="button" className="hq-fold-head" aria-expanded={showInsights} aria-controls="hq-insights" onClick={() => setShowInsights(v => !v)}>
              <span className="hq-label">Insights</span>
              <Chevron open={showInsights} />
            </button>
            {showInsights && (
              <div id="hq-insights" className="hq-fold-body">
                <Insights employees={employees} attIncidents={attIncidents} safetyIncidents={safetyIncidents} />
              </div>
            )}
          </section>
        </div>
      </div>

      {/* ---------- The team ---------- */}
      <section className="hq-team" aria-labelledby="hq-team-h">
        <h3 id="hq-team-h" className="hq-label hq-team-title">The team <span className="hq-count">{stats.total}</span></h3>
        <div className="hq-find">
          <div className="hq-find-row">
            <input
              ref={searchRef}
              className="hq-search-box"
              type="search"
              placeholder="Search team..."
              aria-label="Search team"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <select className="hq-sort-sel" aria-label="Sort team" value={sortBy} onChange={e => setSortBy(e.target.value)}>
              <option value="risk">Most at risk</option>
              <option value="name">Name A-Z</option>
              <option value="streak">Longest clean</option>
            </select>
          </div>
          <div className="hq-chips-row" role="group" aria-label="Filter team">
            {filterChips.map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                className={`hq-fchip ${filter === key ? 'active' : ''}`}
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
              >
                {label} <span className="hq-fchip-n">{count}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="hq-roster">
          {filtered.length === 0 && (
            <div className="hq-empty">
              {employees.length === 0
                ? 'No one on the Attendance tracker yet. Add people there and they show up here.'
                : searching ? `No one named "${search.trim()}".` : 'No one matches this filter.'}
              {employees.length > 0 && (filter !== 'all' || searching) && (
                <div><button type="button" className="hq-btn" onClick={() => { setFilter('all'); setSearch('') }}>Clear filter</button></div>
              )}
            </div>
          )}
          {rosterShown.map(emp => {
            const isExpanded = expandedId === emp.id
            const milestone = nextMilestone(emp.streak)
            const chips = []
            if (emp.attPts > 0) chips.push({ k: 'att', tone: emp.attColor, text: `${emp.attPts} attendance pts` })
            CLIP_TYPES.forEach(t => { if (emp.counts[t.value] > 0) chips.push({ k: t.value, tone: clipColor(emp.counts[t.value]), text: `${t.short} ${emp.counts[t.value]}/${CLIP_LIMIT}` }) })
            if (emp.patterns.length > 0) chips.push({ k: 'pat', tone: 'orange', text: 'Repeat issue' })
            if (emp.openCoaching.length > 0) chips.push({ k: 'open', tone: 'blue', text: `${emp.openCoaching.length} open 1-on-1` })
            if (emp.tasks.weekMissed) chips.push({ k: 'tasks', tone: 'red', text: `Tasks ${emp.tasks.weekDone}/${emp.tasks.weekTotal} this week` })
            const chipsShown = chips.slice(0, isPhone ? 1 : 3)
            const statusWord = emp.color === 'red' ? 'Critical' : emp.color === 'yellow' ? 'Warning' : ''
            const meta = [statusWord, ...emp.boardTeams].filter(Boolean).join(' · ')
            const toggle = () => setExpandedId(isExpanded ? null : emp.id)
            return (
              <div key={emp.id} className={`hq-person ${emp.color} ${isExpanded ? 'open' : ''}`}>
                <div
                  className="hq-person-main"
                  role="button"
                  tabIndex={0}
                  aria-expanded={isExpanded}
                  onClick={toggle}
                  onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle() } }}
                >
                  <div className={`hq-avatar ${emp.color}`} aria-hidden="true">{initials(emp.name)}</div>
                  <div className="hq-person-info">
                    <span className="hq-person-name">{emp.name}</span>
                    {meta && <span className={`hq-sub ${statusWord ? emp.color : ''}`}>{meta}</span>}
                    {chipsShown.length > 0 && (
                      <div className="hq-chips">
                        {chipsShown.map(c => <span key={c.k} className={`hq-chip ${c.tone}`}>{c.text}</span>)}
                        {chips.length > chipsShown.length && <span className="hq-chip plain">+{chips.length - chipsShown.length} more</span>}
                      </div>
                    )}
                  </div>
                  <div className="hq-person-spark" title="Incidents per month, last 6 months">
                    <Spark buckets={emp.trend} color={emp.color === 'green' ? 'var(--ok)' : emp.color === 'yellow' ? 'var(--warn)' : 'var(--bad)'} />
                  </div>
                  <div className="hq-person-streak">
                    <span className={`hq-streak-val ${emp.streak !== Infinity && emp.streak <= 7 ? 'low' : emp.streak === Infinity || emp.streak >= 30 ? 'high' : ''}`}>
                      {streakLabel(emp.streak)}
                    </span>
                    {milestone && <span className="hq-streak-milestone">{milestone - emp.streak}d to {milestone}d</span>}
                  </div>
                  <Chevron open={isExpanded} />
                </div>

                {isExpanded && (
                  <div className="hq-person-detail">
                    <div className="hq-quick">
                      {isManager && (
                        <>
                          <button type="button" className="hq-btn" aria-label={`Log attendance for ${emp.name}`} onClick={() => openQuick(emp, 'attendance')}>+ Attendance</button>
                          <button type="button" className="hq-btn" aria-label={`Log unsafe clip for ${emp.name}`} onClick={() => openQuick(emp, 'safety')}>+ Unsafe clip</button>
                          <button type="button" className="hq-btn" aria-label={`Log 1-on-1 with ${emp.name}`} onClick={() => openCoach(emp)}>+ 1-on-1</button>
                          <button type="button" className="hq-btn positive" aria-label={`Recognize ${emp.name}`} onClick={() => openWin(emp)}><Trophy /> Recognize</button>
                        </>
                      )}
                      <button type="button" className="hq-btn solid" aria-label={`Open ${emp.name}'s profile`} onClick={() => onViewProfile(emp.id)}>Full profile</button>
                    </div>

                    {emp.risk.length > 0 && (
                      <div className="hq-detail-section">
                        <span className="hq-label">Close to the line</span>
                        {emp.risk.map((r, i) => <div key={i} className="hq-flag red">{r}</div>)}
                      </div>
                    )}
                    {emp.patterns.length > 0 && (
                      <div className="hq-detail-section">
                        <span className="hq-label">Repeat issues</span>
                        {emp.patterns.map((p, i) => <div key={i} className="hq-flag orange">{p}</div>)}
                      </div>
                    )}
                    {emp.tasks.weekTotal > 0 && (
                      <div className="hq-detail-section">
                        <span className="hq-label">Tasks</span>
                        <div className="hq-detail-line">{emp.tasks.weekDone} of {emp.tasks.weekTotal} done this week{emp.tasks.weekMissed ? `, ${emp.tasks.weekMissed} missed` : ''}</div>
                      </div>
                    )}
                    {emp.openCoaching.length > 0 && (
                      <div className="hq-detail-section">
                        <span className="hq-label">Open coaching</span>
                        {emp.openCoaching.map(c => (
                          <div key={c.id} className="hq-coaching-item">
                            <div className="hq-coaching-item-info">
                              <span className="hq-coaching-title">{c.title}</span>
                              <span className="hq-coaching-date">{c.created_at?.slice(0, 10)}</span>
                              {c.action_required && <span className="hq-coaching-action">Action: {c.action_required}</span>}
                              {c.follow_up_date && <span className="hq-coaching-followup">Follow-up: {c.follow_up_date}</span>}
                            </div>
                            {isManager && <button type="button" className="hq-btn positive" aria-label={`Resolve ${c.title} for ${emp.name}`} onClick={() => resolveCoaching(c.id)}>Resolve</button>}
                          </div>
                        ))}
                      </div>
                    )}
                    {emp.myWins.length > 0 && (
                      <div className="hq-detail-section">
                        <span className="hq-label">Recent wins ({emp.myWins.length})</span>
                        {emp.myWins.slice(0, 3).map(w => (
                          <div key={w.id} className="hq-win-item">
                            <span className="hq-win-title"><Trophy /> {w.title}</span>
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
        {rosterLimit !== Infinity && filtered.length > rosterLimit && (
          <button type="button" className="hq-more" onClick={() => setRosterAll(true)}>Show all {filtered.length}</button>
        )}
      </section>

      {isManager && taskLink.unlinked.length > 0 && (
        <div className="hq-note">
          Not linked to anyone on Attendance (their tasks don't show in HQ):{' '}
          {taskLink.unlinked.map(u => `${u.member.name}${u.reason === 'ambiguous' ? ` (could be ${u.candidates.join(' or ')})` : ''}`).join(', ')}
        </div>
      )}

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

function Trophy() {
  return (
    <svg className="ico-trophy" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg>
  )
}

function Chevron({ open }) {
  return (
    <span className={`hq-chev ${open ? 'open' : ''}`} aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
    </span>
  )
}

// One person in "Needs you today": merged reasons, one primary action, the rest under "More".
function NeedRow({ maxChips, need, isManager, open, onToggle, onProfile, onResolve, onCoach, onQuick, onWin }) {
  const { emp, reasons, primary, tone } = need
  const shown = reasons.slice(0, maxChips)
  const extra = reasons.length - shown.length
  return (
    <li className={`hq-need ${tone}`}>
      <div className="hq-need-main">
        <div className="hq-need-body">
          <button type="button" className="hq-name" aria-label={`Open ${emp.name}'s profile`} onClick={onProfile}>{emp.name}</button>
          <div className="hq-chips">
            {shown.map(r => <span key={r.key} className={`hq-chip ${r.tone}`}>{r.text}</span>)}
            {extra > 0 && <button type="button" className="hq-chip plain" onClick={onToggle} aria-label={`Show ${extra} more for ${emp.name}`}>+{extra} more</button>}
          </div>
        </div>
        <div className="hq-need-actions">
          {isManager && (primary.type === 'resolve' ? (
            <button type="button" className="hq-btn solid" aria-label={`Resolve follow-up for ${emp.name}`} onClick={() => onResolve(primary.log.id)}>Resolve</button>
          ) : (
            <button type="button" className="hq-btn solid" aria-label={`Start 1-on-1 with ${emp.name}`} onClick={() => onCoach(emp, primary.title)}>Start 1-on-1</button>
          ))}
          <button type="button" className="hq-btn icon" aria-expanded={open} aria-label={`More for ${emp.name}`} onClick={onToggle}>
            <Chevron open={open} />
          </button>
        </div>
      </div>
      {open && (
        <div className="hq-need-more">
          {extra > 0 && (
            <div className="hq-chips">
              {reasons.slice(maxChips).map(r => <span key={r.key} className={`hq-chip ${r.tone}`}>{r.text}</span>)}
            </div>
          )}
          <div className="hq-quick">
            {isManager && (
              <>
                <button type="button" className="hq-btn" aria-label={`Log attendance for ${emp.name}`} onClick={() => onQuick(emp, 'attendance')}>+ Attendance</button>
                <button type="button" className="hq-btn" aria-label={`Log unsafe clip for ${emp.name}`} onClick={() => onQuick(emp, 'safety')}>+ Unsafe clip</button>
                {primary.type === 'resolve' && (
                  <button type="button" className="hq-btn" aria-label={`Log 1-on-1 with ${emp.name}`} onClick={() => onCoach(emp)}>+ 1-on-1</button>
                )}
                <button type="button" className="hq-btn positive" aria-label={`Recognize ${emp.name}`} onClick={() => onWin(emp)}><Trophy /> Recognize</button>
              </>
            )}
            <button type="button" className="hq-btn" aria-label={`Open ${emp.name}'s profile`} onClick={onProfile}>Full profile</button>
          </div>
        </div>
      )}
    </li>
  )
}
