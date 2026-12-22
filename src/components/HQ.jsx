import React, { Suspense, useState, useEffect, useMemo, useRef } from 'react'
import { lazyRetry } from '../lazy'
import ErrorBoundary from './ErrorBoundary'
import { buildFleet, fleetDigest } from '../fleetLogic'
import { supabase } from '../supabase'
import { uid } from '../store'
import Spark from './Spark'
import Insights from './Insights'
import HQHero from './HQHero'
import HQToday from './HQToday'
import HQFocus from './HQFocus'
import DigestCard from './DigestCard'
import { buildNeeds, splitNeeds, headlineParts, staleList } from '../hqBrief'
import { useHqData, timeAgo } from '../hqData'
import { useHqExtras } from '../hqExtras'
import { buildPdFocus, belowAjsList, ajsNote, perfByPerson, leaderIsStale } from '../hqPd'
import { syncedAgo } from '../leaderboardData'
import { LbSyncBadge } from './LbParts'
import { syncStatus } from '../lbLogic'
import {
  ATT_TYPES, CLIP_TYPES, attPoints, clipCounts, clipMax, attColor, clipColor, worstColor,
  riskScore, streakDays, nextMilestone, riskNotes, detectPatterns, monthlyBuckets,
  matchSafetyMember, daysSince, daysUntil, toDayStr, todayStart, CLIP_LIMIT, initials,
  linkTaskMembers, taskStats,
} from '../hqLogic'
import './HQ.css'
const GauntletManager = lazyRetry(() => import('./gauntlet/GauntletManager.jsx'))

const RANK = { red: 0, yellow: 1, green: 2 }

function streakLabel(days) {
  if (days === Infinity) return 'Clean record'
  if (days === 0) return 'Incident today'
  return `${days}d clean`
}

function streakPhrase(days) {
  return days === Infinity ? 'no incidents on record' : `${days} days with no incidents`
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
// `hq` is optional: when the parent passes the result of useHqData() the data is shared and survives
// profile and tab switches. Without it HQ loads (and caches) its own.
export default function HQ({ isManager, onViewProfile, board, onGoTab, hq: hqProp, coachCode }) {
  const own = useHqData({ enabled: !hqProp })
  const hq = hqProp || own
  const { attMembers, attIncidents, safetyMembers, safetyIncidents, coachingLogs, wins, leader, loading, loadError } = hq
  const setAttIncidents = f => hq.set('attIncidents', f)
  const setSafetyMembers = f => hq.set('safetyMembers', f)
  const setSafetyIncidents = f => hq.set('safetyIncidents', f)
  const setCoachingLogs = f => hq.set('coachingLogs', f)
  const setWins = f => hq.set('wins', f)
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 30000); return () => clearInterval(t) }, [])
  const [filter, setFilter] = useState('all') // all | attention | green
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState('risk') // risk | name | streak
  const [expandedId, setExpandedId] = useState(null)
  const [showInsights, setShowInsights] = useState(false)
  const [moreId, setMoreId] = useState(null) // row in "Needs you today" showing its extra actions
  const [needsAll, setNeedsAll] = useState(false)
  const [checkinsOpen, setCheckinsOpen] = useState(false)
  const [resolveSheet, setResolveSheet] = useState(null) // { emp, log }
  const [resolveText, setResolveText] = useState('')
  const [resolveNext, setResolveNext] = useState('')
  const [resolveError, setResolveError] = useState(null)
  const [undo, setUndo] = useState(null) // { logId, newLogId, prevOutcome }
  const [actionError, setActionError] = useState(null)
  const [thanksOpen, setThanksOpen] = useState(false)
  const [thanksAll, setThanksAll] = useState(false)
  const [rosterAll, setRosterAll] = useState(false)
  const isPhone = useMedia('(max-width: 700px)')
  const needsRef = useRef(null)
  const searchRef = useRef(null)

  const [coachModal, setCoachModal] = useState(null) // { emp, title, trigger? }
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

  const { pd, routeDays } = useHqExtras({ enabled: !loading && isManager !== false, leaderDate: leader?.period_date })
  const perfById = useMemo(() => perfByPerson(leader, attMembers), [leader, attMembers])
  const pdModel = useMemo(() => (pd && !pd.rosterMissing && pd.snapshots?.length ? buildPdFocus(pd) : null), [pd])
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

  // One line on the fleet (trucks that can't drive, oldest open issue). Empty when there is nothing to say.
  const fleetLine = useMemo(() => {
    if (!isManager || !board) return ''
    try {
      const truckId = (board.teams || []).find(t => t.name === board.truckTeamName)?.id
      if (!truckId) return ''
      const trucks = (board.members || []).filter(m => m.team_id === truckId)
      const ids = new Set(trucks.map(m => m.id))
      return fleetDigest(buildFleet(trucks, (board.tasks || []).filter(t => ids.has(t.memberId)))).line || ''
    } catch { return '' }
  }, [isManager, board])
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

    const stale = staleList(employees, daysSince)

    const recognize = employees
      .filter(e => e.streak >= 30 && !e.myWins.some(w => daysSince(w.date) <= 30))
      .sort((a, b) => (a.streak === b.streak ? 0 : b.streak - a.streak || (b.streak === Infinity ? 1 : -1)))

    const missedTasks = employees
      .filter(e => e.tasks.missed30 > 0)
      .sort((a, b) => b.tasks.missed30 - a.tasks.missed30)

    const dueToday = employees
      .filter(e => e.tasks.dueToday.some(d => !d.done))
      .map(e => ({ emp: e, open: e.tasks.dueToday.filter(d => !d.done) }))

    const ajs = belowAjsList(perfById)
    // People Dev red flags (below standard several months running) become one check-in reason.
    const pdFlags = (pdModel?.focus || [])
      .filter(f => f.redFlags.length && byId[f.attId])
      .map(f => ({ emp: byId[f.attId], text: f.redFlags[0].text.replace(/ \(.*$/, '') }))
    return { critical, followUps, nearLimit, stale, recognize, missedTasks, dueToday, belowAjs: ajs.below, ajsCounted: ajs.counted, pdFlags }
  }, [employees, coachingLogs, byId, perfById, pdModel])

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
  // draft (optional): { title, action, followUp, trigger } prefill, e.g. from the AJS coach.
  function openCoach(emp, title, draft) {
    setCoachModal({ emp, title: draft?.title || title || `1-on-1 with ${emp.name}`, trigger: draft?.trigger || 'manual' })
    setCoachOutcome(''); setCoachAction(draft?.action || ''); setCoachFollowUp(draft?.followUp || '')
    setActionError(null)
  }

  async function saveCoaching(e) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    const row = {
      id: uid(),
      employee_id: coachModal.emp.id,
      trigger: coachModal.trigger || 'manual',
      title: coachModal.title.trim() || '1-on-1',
      outcome: coachOutcome.trim() || null,
      action_required: coachAction.trim() || null,
      follow_up_date: coachFollowUp || null,
    }
    setActionError(null)
    const { error } = await supabase.from('coaching_logs').insert(row)
    setSaving(false)
    if (error) { console.error(error); setActionError("Couldn't save. Check your connection and try again."); return }
    setCoachingLogs(prev => [{ ...row, created_at: new Date().toISOString() }, ...prev])
    setCoachModal(null)
  }

  // Resolve opens a small sheet: what happened, optional next follow-up, then Done (or close without notes).
  function openResolve(emp, log) {
    setResolveSheet({ emp, log }); setResolveText(''); setResolveNext(''); setResolveError(null)
  }
  const inDays = n => { const d = todayStart(); d.setDate(d.getDate() + n); return toDayStr(d) }
  async function submitResolve(e, quick = false) {
    e?.preventDefault?.()
    if (saving || !resolveSheet) return
    setSaving(true); setResolveError(null)
    const { emp, log } = resolveSheet
    const completed_at = new Date().toISOString()
    const note = quick ? '' : resolveText.trim()
    const outcome = note ? [log.outcome, `Closed: ${note}`].filter(Boolean).join('\n') : log.outcome ?? null
    const { error } = await supabase.from('coaching_logs').update({ completed_at, outcome }).eq('id', log.id)
    if (error) { console.error(error); setSaving(false); setResolveError("Couldn't save. Check your connection and try again."); return }
    setCoachingLogs(prev => prev.map(c => (c.id === log.id ? { ...c, completed_at, outcome } : c)))
    let newLogId = null
    if (!quick && resolveNext) {
      const row = { id: uid(), employee_id: emp.id, trigger: 'manual', title: log.title, outcome: null, action_required: log.action_required ?? null, follow_up_date: resolveNext }
      const r = await supabase.from('coaching_logs').insert(row)
      if (r.error) {
        console.error(r.error)
        setSaving(false)
        setResolveSheet(null)
        setActionError('Closed the follow-up, but the next one was not saved. Add it with +1-on-1.')
        setUndo({ logId: log.id, newLogId: null, prevOutcome: log.outcome ?? null })
        return
      }
      newLogId = row.id
      setCoachingLogs(prev => [{ ...row, created_at: new Date().toISOString() }, ...prev])
    }
    setSaving(false)
    setResolveSheet(null)
    setUndo({ logId: log.id, newLogId, prevOutcome: log.outcome ?? null })
  }
  // Undo within 8 seconds: reopen the log and delete the follow-up created with it.
  useEffect(() => {
    if (!undo) return
    const t = setTimeout(() => setUndo(null), 8000)
    return () => clearTimeout(t)
  }, [undo])
  async function doUndo() {
    const u = undo
    if (!u) return
    const a = await supabase.from('coaching_logs').update({ completed_at: null, outcome: u.prevOutcome }).eq('id', u.logId)
    if (a.error) { setActionError("Couldn't undo. Check your connection."); setUndo(null); return }
    setCoachingLogs(prev => prev.map(c => (c.id === u.logId ? { ...c, completed_at: null, outcome: u.prevOutcome } : c)))
    if (u.newLogId) {
      const d = await supabase.from('coaching_logs').delete().eq('id', u.newLogId)
      if (!d.error) setCoachingLogs(prev => prev.filter(c => c.id !== u.newLogId))
      else setActionError("Reopened the follow-up, but couldn't remove the new one.")
    }
    setUndo(null)
  }
  // Used by "Send shout-out": logs a win once. Returns true when saved (or it was already there).
  async function shoutOut(emp, win) {
    const exists = wins.some(w => w.employee_id === emp.id && String(w.title).trim().toLowerCase() === win.title.toLowerCase() && String(w.date).slice(0, 7) === toDayStr(todayStart()).slice(0, 7))
    if (exists) return true
    const row = { id: uid(), employee_id: emp.id, title: win.title, note: win.note || null, date: toDayStr(todayStart()) }
    const { error } = await supabase.from('employee_wins').insert(row)
    if (error) { console.error(error); return false }
    setWins(prev => [{ ...row, created_at: new Date().toISOString() }, ...prev])
    return true
  }
  function openWin(emp, title = '') {
    setWinModal(emp); setWinTitle(title); setWinNote(''); setActionError(null)
  }

  async function saveWin(e) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    setActionError(null)
    const row = {
      id: uid(),
      employee_id: winModal.id,
      title: winTitle.trim(),
      note: winNote.trim() || null,
      date: toDayStr(todayStart()),
    }
    const { error } = await supabase.from('employee_wins').insert(row)
    setSaving(false)
    if (error) { console.error(error); setActionError("Couldn't save. Check your connection and try again."); return }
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

  if (loading && !attMembers.length) {
    return (
      <div className="hq-loading">
        <div className="loading-spinner" />
        <p>Loading HQ...</p>
      </div>
    )
  }

  const needs = buildNeeds(brief)
  const { urgent, checkin } = splitNeeds(needs)
  const needLimit = isPhone ? 5 : 8
  const urgentShown = needsAll ? urgent : urgent.slice(0, needLimit)
  const ajsLine = ajsNote({ counted: brief.ajsCounted, below: brief.belowAjs })
  const leaderStale = leaderIsStale(leader)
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

  const renderNeed = n => (
    <NeedRow
      key={n.emp.id}
      need={n}
      maxChips={2}
      isManager={isManager}
      open={moreId === n.emp.id}
      onToggle={() => setMoreId(cur => (cur === n.emp.id ? null : n.emp.id))}
      onProfile={() => onViewProfile(n.emp.id)}
      onResolve={() => openResolve(n.emp, n.primary.log)}
      onCoach={openCoach}
      onQuick={openQuick}
      onWin={openWin}
    />
  )
  const filterChips = [
    ['all', 'All', stats.total],
    ['attention', 'Needs attention', stats.red + stats.yellow],
    ['green', 'Good standing', stats.green],
  ]

  return (
    <div className="hq">
      <HQHero parts={headlineParts({ urgent, checkin })} done={needs.length === 0} onJump={jumpToNeeds} onFind={findSomeone}
        updatedText={hq.updatedAt ? `Updated ${timeAgo(hq.updatedAt)}` : ''} refreshing={hq.refreshing} onRefresh={() => hq.reload({ silent: true })} />
      {loadError && <div className="hq-banner" role="alert">{loadError}{hq.updatedAt ? ` Showing data from ${new Date(hq.updatedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.` : ''}</div>}
      {hq.hqTablesMissing && <div className="hq-banner" role="alert">Coaching and wins tables are missing. Run supabase/hq_tables.sql in the Supabase SQL editor.</div>}
      {actionError && <div className="hq-banner" role="alert">{actionError} <button type="button" className="hq-link" onClick={() => setActionError(null)}>Dismiss</button></div>}
      {isManager && <HQToday board={board} onGoTab={onGoTab} />}
      {fleetLine && (
        <p className="hq-teamnote">
          {fleetLine}{onGoTab && <> <button type="button" className="hq-link" onClick={() => onGoTab('fleet')}>Open Fleet</button></>}
        </p>
      )}
      {isManager && (
        <ErrorBoundary resetKey="gauntlet-mgr" title="Coach view hit a problem" message="The rest of HQ still works.">
          <Suspense fallback={null}><GauntletManager accessCode={coachCode} /></Suspense>
        </ErrorBoundary>
      )}

      <div className="hq-top">
        {/* ---------- Needs you today ---------- */}
        <section className="hq-panel hq-needs" aria-labelledby="hq-needs-h">
          <header className="hq-panel-head">
            <h3 id="hq-needs-h" ref={needsRef} tabIndex={-1} className="hq-label">Needs you today</h3>
            <span className="hq-count">{urgent.length}</span>
          </header>
          {needs.length === 0 ? (
            <div className="hq-clear">
              <span className="hq-clear-ico" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
              </span>
              <div>
                <strong>Nobody needs you right now.</strong>
                {brief.recognize[0] && <span>Next: say thanks to {brief.recognize[0].name} ({streakPhrase(brief.recognize[0].streak)}).</span>}
              </div>
            </div>
          ) : (
            <>
              {urgent.length === 0 && <p className="hq-sub hq-pad">Nothing urgent today.</p>}
              {urgent.length > 0 && (
                <ul className="hq-need-list">
                  {urgentShown.map(n => renderNeed(n))}
                </ul>
              )}
              {urgent.length > needLimit && (
                <button type="button" className="hq-more" onClick={() => setNeedsAll(v => !v)} aria-expanded={needsAll}>
                  {needsAll ? 'Show fewer' : `Show ${urgent.length - needLimit} more`}
                </button>
              )}
              {checkin.length > 0 && (
                <>
                  <button type="button" className="hq-more hq-checkin-toggle" onClick={() => setCheckinsOpen(v => !v)} aria-expanded={checkinsOpen}>
                    {checkinsOpen ? 'Hide check-ins' : `Show ${checkin.length} check-in${checkin.length === 1 ? '' : 's'}`}
                  </button>
                  {checkinsOpen && (
                    <ul className="hq-need-list" aria-label="Check-ins">
                      {checkin.map(n => renderNeed(n))}
                    </ul>
                  )}
                </>
              )}
            </>
          )}
        </section>

        <div className="hq-side">
          {/* ---------- Team note: res AJS ---------- */}
          {leader?.captured_at && syncStatus(leader.captured_at).level !== 'ok' && <LbSyncBadge capturedAt={leader.captured_at} />}
          {ajsLine && (
            <p className="hq-teamnote">
              {ajsLine}
              {leader?.captured_at && <span className={leaderStale ? 'hq-stale' : ''}> · Leaderboard synced {syncedAgo(leader.captured_at)}</span>}
              {onGoTab
                ? <> · <button type="button" className="hq-link" onClick={() => onGoTab('leaderboard')}>See Leaderboard</button></>
                : ' · Details are on the Leaderboard'}
            </p>
          )}
          {isManager && (
            <HQFocus employees={employees} perfById={perfById} pdModel={pdModel} pd={pd} routeDays={routeDays} onGoTab={onGoTab}
              onLog={(emp, draft) => openCoach(emp, null, draft)} onShout={shoutOut} />
          )}
          {isManager && (
            <DigestCard board={board} attMembers={attMembers} attIncidents={attIncidents} safetyMembers={safetyMembers}
              safetyIncidents={safetyIncidents} coachingLogs={coachingLogs} wins={wins} />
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
                            <span className="hq-sub">{streakPhrase(e.streak)}, no win logged in 30 days</span>
                          </div>
                          {isManager && (
                            <button type="button" className="hq-btn positive" aria-label={`Recognize ${e.name}`} onClick={() => openWin(e, e.streak === Infinity ? 'Clean record, no incidents' : `${e.streak} days incident-free`)}>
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
                            {isManager && <button type="button" className="hq-btn positive" aria-label={`Resolve ${c.title} for ${emp.name}`} onClick={() => openResolve(emp, c)}>Resolve</button>}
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
                <input className="field-input" type="date" max={toDayStr(todayStart())} value={qDate} onChange={e => setQDate(e.target.value)} />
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
                {actionError && <p className="error-msg">{actionError}</p>}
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
                {actionError && <p className="error-msg">{actionError}</p>}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-cancel" onClick={() => setWinModal(null)}>Cancel</button>
                <button type="submit" className="btn-confirm" disabled={saving || !winTitle.trim()}>{saving ? 'Saving...' : 'Save Win'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* ---------- Close a follow-up ---------- */}
      {resolveSheet && (
        <div className="modal-overlay" onClick={() => setResolveSheet(null)}>
          <div className="modal" style={{ maxWidth: 420 }} onClick={e => e.stopPropagation()} role="dialog" aria-label={`Close follow-up with ${resolveSheet.emp.name}`}>
            <div className="modal-header">
              <h2>Close follow-up with {resolveSheet.emp.name}</h2>
              <button className="modal-close" onClick={() => setResolveSheet(null)} aria-label="Cancel">✕</button>
            </div>
            <form onSubmit={submitResolve}>
              <div className="modal-body">
                <p className="hq-sub">{resolveSheet.log.title}</p>
                <label className="field-label">What happened (optional)</label>
                <textarea className="field-input" rows={3} value={resolveText} onChange={e => setResolveText(e.target.value)} autoFocus />
                <label className="field-label">Next follow-up (optional)</label>
                <div className="hq-quick">
                  <button type="button" className={`hq-btn ${resolveNext === inDays(7) ? 'solid' : ''}`} onClick={() => setResolveNext(inDays(7))}>In 1 week</button>
                  <button type="button" className={`hq-btn ${resolveNext === inDays(14) ? 'solid' : ''}`} onClick={() => setResolveNext(inDays(14))}>In 2 weeks</button>
                  <button type="button" className={`hq-btn ${resolveNext === '' ? 'solid' : ''}`} onClick={() => setResolveNext('')}>No more</button>
                </div>
                <input className="field-input" type="date" min={toDayStr(todayStart())} value={resolveNext} onChange={e => setResolveNext(e.target.value)} aria-label="Next follow-up date" />
                {resolveError && <p className="error-msg" role="alert">{resolveError}</p>}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-cancel" disabled={saving} onClick={e => submitResolve(e, true)}>Close without notes</button>
                <button type="submit" className="btn-confirm" disabled={saving}>{saving ? 'Saving...' : 'Done'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {undo && (
        <div className="hq-toast" role="status">
          <span>Follow-up closed.</span>
          <button type="button" className="hq-toast-btn" onClick={doUndo}>Undo</button>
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
            <button type="button" className="hq-btn solid" aria-label={`Resolve follow-up for ${emp.name}`} onClick={onResolve}>Resolve</button>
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
