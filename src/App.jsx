import React, { Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { uid, getWeekStartForTeam, setWeekStartForTeam } from './store'
import { supabase } from './supabase'
import { lazyRetry } from './lazy'
import { toast, toastError } from './toast'
import { useToday, denverToday, mondayOf } from './dates'
import { useHqData } from './hqData'
import { useFleetSync } from './fleetSync'
import { getMyName, trackWrite } from './fleetData'
import { nextCompletion, applyCompletion, mergeCompletions, fetchAllRows, uniqueByName, splitForNewWeek } from './taskLogic'
import { parseHash, buildHash, resolveRoute, sameRoute, defaultView, BOARD_FREE_VIEWS, PALETTE_TABS } from './nav'
import { isMissingTable } from './feedbackLogic'
import { archiveOrAsk, completionsFor } from './backupData'
import { activeRows, softRemove, confirmPermanent } from './softDelete'
import Header from './components/Header'
import ErrorBoundary from './components/ErrorBoundary'
import ToastHost from './components/Toast'
import InstallPrompt from './components/InstallPrompt'
// Operator pages stay in the main bundle (small, and weak signal in the yard is where a lazy fetch hurts).
import Attendance from './components/Attendance'
import Leaderboard from './components/Leaderboard'
import EodYard from './components/EodYard'
import FleetReport from './components/FleetReport'
import Feedback from './components/Feedback'
// Everything else loads when first opened.
const Dashboard = lazyRetry(() => import('./components/Dashboard'))
const SlcCalendar = lazyRetry(() => import('./components/SlcCalendar'))
const ShopManagement = lazyRetry(() => import('./components/ShopManagement'))
const SlcEngine = lazyRetry(() => import('./components/SlcEngine'))
const Loco = lazyRetry(() => import('./components/Loco'))
const Safety = lazyRetry(() => import('./components/Safety'))
const HQ = lazyRetry(() => import('./components/HQ'))
const Profile = lazyRetry(() => import('./components/Profile'))
const Palette = lazyRetry(() => import('./components/Palette'))
const FleetBoard = lazyRetry(() => import('./components/FleetBoard'))
const DayPlanner = lazyRetry(() => import('./components/DayPlanner'))
const PdPlanner = lazyRetry(() => import('./components/PdPlanner'))
const Gauntlet = lazyRetry(() => import('./components/gauntlet/Gauntlet'))
const AssignModal = lazyRetry(() => import('./components/AssignModal'))
const TruckIssueModal = lazyRetry(() => import('./components/TruckIssueModal'))
const MembersModal = lazyRetry(() => import('./components/MembersModal'))
const NotifyModal = lazyRetry(() => import('./components/NotifyModal'))
import './App.css'

const TRUCK_TEAM_NAME = 'Truck Maintenance'
const MANAGER_PASSWORD = 'BOLT' // case-sensitive. Login only: never reuse it as the Gauntlet coach code.
const LAST_ROUTE_KEY = 'last_route'
const TEAM_KEY = 'active_team'

const PAGE_TITLES = { ...Object.fromEntries(PALETTE_TABS.map(t => [t.view, t.label])), pd: 'People Development', scenarios: 'People Development', engine: 'The SLC Engine', dashboard: 'Tasks', slc: 'SLC Calendar' }

const readStore = (k, fallback = null) => { try { return localStorage.getItem(k) ?? fallback } catch { return fallback } }
const writeStore = (k, v) => { try { localStorage.setItem(k, v) } catch { /* private mode */ } }

function sessionRole() {
  let m = null
  try { m = sessionStorage.getItem('mgr') } catch { /* ignore */ }
  return { isManager: m === '1' || m === 'fleet', fleetOnly: m === 'fleet', isEngine: false }
}

function initialRoute(role) {
  const fromHash = parseHash(window.location.hash)
  if (fromHash) return resolveRoute(fromHash, role)
  if (role.isManager && !role.fleetOnly) {
    const saved = parseHash(readStore(LAST_ROUTE_KEY, ''))
    if (saved) return resolveRoute(saved, role)
  }
  return { view: defaultView(role), profileId: null }
}

const Loading = ({ text = 'Loading...' }) => (
  <div className="main-loading" role="status"><div className="loading-spinner" /><p>{text}</p></div>
)

export default function App() {
  const today = useToday() // Denver calendar day; flips at midnight even if the app stays open
  const [teams, setTeams] = useState([])
  const [activeTeamId, setActiveTeamIdRaw] = useState(() => readStore(TEAM_KEY))
  const [members, setMembers] = useState([])
  const [tasks, setTasks] = useState([])
  const [boardState, setBoardState] = useState('loading') // loading | ready | error
  const [boardError, setBoardError] = useState(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [paletteSeen, setPaletteSeen] = useState(false)
  const [selectedDay, setSelectedDay] = useState(() => denverToday())
  const [assignModal, setAssignModal] = useState(false)
  const [editTask, setEditTask] = useState(null)
  const [membersModal, setMembersModal] = useState(false)
  const [notifyModal, setNotifyModal] = useState(false)
  const [reportOpen, setReportOpen] = useState(false) // Report truck problem, from the EOD page
  const [isManager, setIsManager] = useState(() => sessionRole().isManager)
  // Fleet login: manager rights, but only the Fleet section is shown.
  const [fleetOnly, setFleetOnly] = useState(() => sessionRole().fleetOnly)
  const [isEngine, setIsEngine] = useState(false) // not persisted: re-prompts each session
  const [feedbackNew, setFeedbackNew] = useState(0)
  const [online, setOnline] = useState(() => navigator.onLine !== false)
  const [theme, setTheme] = useState(() => {
    const saved = readStore('theme')
    if (saved === 'dark' || saved === 'light') return saved
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })
  const role = useMemo(() => ({ isManager, fleetOnly, isEngine }), [isManager, fleetOnly, isEngine])
  const [route, setRoute] = useState(() => initialRoute(sessionRole()))
  const cur = resolveRoute(route, role) // what is actually shown (never a page this person may not see)
  const view = cur.view
  const profileId = cur.profileId
  const hash = buildHash(cur)

  // ---------- Theme ----------
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    writeStore('theme', theme)
    document.querySelectorAll('meta[name="theme-color"]').forEach(m => { m.removeAttribute('media'); m.setAttribute('content', theme === 'dark' ? '#070A14' : '#EEF1F8') })
  }, [theme])
  const toggleTheme = () => setTheme(t => (t === 'dark' ? 'light' : 'dark'))

  // ---------- Routing (hash URLs: Back works, refresh keeps the page) ----------
  const scrollMap = useRef({})
  const hashRef = useRef(hash)
  hashRef.current = hash
  const navigate = useCallback((next, { replace = false, as = role } = {}) => {
    const target = resolveRoute(next, as)
    const h = buildHash(target)
    scrollMap.current[hashRef.current] = window.scrollY
    if (window.location.hash !== h) {
      const state = { app: true, i: (window.history.state?.i ?? 0) + (replace ? 0 : 1) }
      try { window.history[replace ? 'replaceState' : 'pushState'](state, '', h) } catch { window.location.hash = h }
    }
    setRoute(target)
  }, [role])
  const setView = useCallback(v => navigate({ view: v, profileId: null }), [navigate])

  // Back / forward / a hand-edited hash.
  useEffect(() => {
    const onPop = () => setRoute(parseHash(window.location.hash) || { view: defaultView(role), profileId: null })
    window.addEventListener('popstate', onPop)
    window.addEventListener('hashchange', onPop)
    return () => { window.removeEventListener('popstate', onPop); window.removeEventListener('hashchange', onPop) }
  }, [role])

  // Keep the address bar in step with the page (also when a guard changed it), and remember the section.
  useEffect(() => {
    const legacy = parseHash(window.location.hash)?.legacy
    if (!legacy && window.location.hash !== hash) {
      try { window.history.replaceState({ app: true, i: window.history.state?.i ?? 0 }, '', hash) } catch { /* ignore */ }
    }
    if (isManager && !fleetOnly) writeStore(LAST_ROUTE_KEY, buildHash({ view: cur.view, profileId: null }))
    const y = scrollMap.current[hash] || 0
    requestAnimationFrame(() => window.scrollTo(0, y))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash])

  const goBack = useCallback(fallback => {
    if ((window.history.state?.i ?? 0) > 0) window.history.back()
    else navigate(fallback, { replace: true })
  }, [navigate])

  // ---------- Data ----------
  const setActiveTeamId = useCallback(id => { setActiveTeamIdRaw(id); if (id) writeStore(TEAM_KEY, id) }, [])
  const loadSeq = useRef(0)
  const loadBoard = useCallback(async () => {
    const seq = ++loadSeq.current
    setBoardState('loading'); setBoardError(null)
    try {
      const { data: teamsData, error: tErr } = await supabase.from('teams').select('*').order('name')
      if (tErr) throw tErr
      const loadedTeams = teamsData || []
      const truckId = loadedTeams.find(t => t.name === TRUCK_TEAM_NAME)?.id
      let membersData = [], tasksRows = [], completionRows = []
      if (isManager) {
        // Managers: whole board, read past the 1000-row cap.
        const [mRes, tRows, cRows] = await Promise.all([
          activeRows('members', f => { const q = supabase.from('members').select('*'); return (f ? q.is('removed_at', null) : q).order('name') }),
          fetchAllRows((a, b) => supabase.from('tasks').select('*').order('id').range(a, b)),
          fetchAllRows((a, b) => supabase.from('completions').select('*').order('task_id').order('day').range(a, b)),
        ])
        if (mRes.error) throw mRes.error
        membersData = mRes.data || []; completionRows = cRows
        const liveIds = new Set(membersData.map(x => x.id))
        tasksRows = tRows.filter(t => liveIds.has(t.member_id)) // tasks of removed people stay in the database, hidden here
      } else if (truckId) {
        // Operators: only the trucks and their issues. No other people, tasks or check-offs.
        const { data: m, error: mErr } = await activeRows('members', f => { const q = supabase.from('members').select('*').eq('team_id', truckId); return (f ? q.is('removed_at', null) : q).order('name') })
        if (mErr) throw mErr
        membersData = m || []
        const ids = membersData.map(x => x.id)
        if (ids.length) {
          const { data: t, error: tkErr } = await supabase.from('tasks').select('*').in('member_id', ids)
          if (tkErr) throw tkErr
          tasksRows = t || []
        }
      }
      if (seq !== loadSeq.current) return // a newer load took over
      setTeams(loadedTeams)
      setActiveTeamIdRaw(prev => {
        if (prev && loadedTeams.some(t => t.id === prev)) return prev
        return loadedTeams[0]?.id ?? null
      })
      setMembers(membersData)
      setTasks(mergeCompletions(tasksRows, completionRows))
      setBoardState('ready')
    } catch (err) {
      if (seq !== loadSeq.current) return
      console.error(err)
      setBoardError('Failed to load data. Check your connection.')
      setBoardState('error')
    }
  }, [isManager])
  useEffect(() => { loadBoard() }, [loadBoard])

  // Online / offline bar.
  useEffect(() => {
    const on = () => { setOnline(true); if (boardState === 'error') loadBoard() }
    const off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [boardState, loadBoard])

  // Midnight in Denver: move the Daily Check-in day forward if it was on the old "today".
  useEffect(() => { setSelectedDay(prev => (prev < today ? today : prev)) }, [today])

  // Cmd/Ctrl+K opens search for managers.
  useEffect(() => {
    function onKey(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && isManager && !fleetOnly) {
        e.preventDefault(); setPaletteSeen(true); setPaletteOpen(o => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isManager, fleetOnly])

  // ---------- Derived (all before any render branch) ----------
  const truckTeamId = teams.find(t => t.name === TRUCK_TEAM_NAME)?.id
  // Fleet login can only be on the truck board: derive it instead of setting state while rendering.
  const effTeamId = fleetOnly && truckTeamId ? truckTeamId : activeTeamId
  const activeTeam = teams.find(t => t.id === effTeamId)
  const isTruckTeam = activeTeam?.name === TRUCK_TEAM_NAME
  const activeMembers = useMemo(() => members.filter(m => m.team_id === effTeamId), [members, effTeamId])
  const activeTasks = useMemo(() => { const ids = new Set(activeMembers.map(m => m.id)); return tasks.filter(t => ids.has(t.memberId)) }, [tasks, activeMembers])
  const yardTrucks = useMemo(() => members.filter(m => m.team_id === truckTeamId), [members, truckTeamId])
  const yardTasks = useMemo(() => { const ids = new Set(yardTrucks.map(m => m.id)); return tasks.filter(t => ids.has(t.memberId)) }, [tasks, yardTrucks])
  const locked = !isManager
  const showHq = isManager && !fleetOnly
  const hq = useHqData({ enabled: showHq })

  // A #truck=17 link opens the Fleet board on that truck for managers.
  useEffect(() => {
    if (!truckTeamId || !isManager) return
    if (parseHash(window.location.hash)?.legacy !== 'truck') return
    setActiveTeamId(truckTeamId) // the route already resolved to the board; FleetBoard reads truck=N itself
  }, [truckTeamId, isManager, setActiveTeamId])

  // Fleet sync: keep truck issues fresh on the pages that show them (hook owned by the fleet builder).
  const truckIds = useMemo(() => yardTrucks.map(m => m.id), [yardTrucks])
  useFleetSync(truckIds, setTasks, boardState === 'ready' && ['eod', 'dashboard', 'daily'].includes(view))

  // Feedback badge for managers: count of new items. Fails soft when the table does not exist yet.
  useEffect(() => {
    if (!showHq) { setFeedbackNew(0); return }
    let dead = false
    supabase.from('app_feedback').select('id', { count: 'exact', head: true }).eq('status', 'new').then(({ count, error }) => {
      if (!dead && !error && !isMissingTable(error)) setFeedbackNew(count || 0)
    })
    return () => { dead = true }
  }, [showHq])

  // The page a person was on before opening Feedback (sent along with their message).
  const fromView = useRef('')
  const prevView = useRef(view)
  useEffect(() => { if (prevView.current !== view) { if (prevView.current !== 'feedback') fromView.current = prevView.current; prevView.current = view } }, [view])

  // Coming back from a profile to HQ: refresh HQ data (Profile can add incidents and notes).
  const lastProfile = useRef(null)
  useEffect(() => {
    if (lastProfile.current && !profileId && view === 'hq') hq.reload?.({ silent: true })
    lastProfile.current = profileId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId, view])

  // ---------- Login ----------
  function loginManager(password) {
    // Passwords live in the code (the browser checks them), like 'fleet' and 'engine' below.
    if (password === MANAGER_PASSWORD) {
      try { sessionStorage.setItem('mgr', '1') } catch { /* ignore */ }
      const next = { isManager: true, fleetOnly: false, isEngine }
      setIsManager(true); setFleetOnly(false)
      const saved = parseHash(readStore(LAST_ROUTE_KEY, ''))
      navigate(saved || { view: 'hq' }, { replace: true, as: next })
      return true
    }
    if (password.trim().toLowerCase() === 'fleet') {
      try { sessionStorage.setItem('mgr', 'fleet') } catch { /* ignore */ }
      setIsManager(true); setFleetOnly(true)
      if (truckTeamId) setActiveTeamId(truckTeamId)
      navigate({ view: 'dashboard' }, { replace: true, as: { isManager: true, fleetOnly: true, isEngine: false } })
      return true
    }
    // The same login box unlocks the hidden SLC Engine tab (top-3 leadership).
    // Engine access is state-only, so it re-prompts each session.
    if (password.trim().toLowerCase() === 'engine') {
      setIsEngine(true)
      navigate({ view: 'engine' }, { replace: true, as: { ...role, isEngine: true } })
      return true
    }
    return false
  }

  function logoutManager() {
    try { sessionStorage.removeItem('mgr') } catch { /* ignore */ }
    setIsManager(false); setFleetOnly(false); setIsEngine(false)
    navigate({ view: 'eod' }, { replace: true, as: { isManager: false, fleetOnly: false, isEngine: false } })
  }

  // ---------- Task writes. Each one tells the person when it failed; state changes only after the save worked. ----------
  const saveFailed = (error, what = 'save') => { console.error(error); toastError(`Could not ${what}. Check your connection and try again.`) }

  async function addTask(task) {
    const id = uid()
    const { error } = await trackWrite(() => supabase.from('tasks').insert({
      id, name: task.name, description: task.description || '', member_id: task.memberId, days: task.days,
      priority: task.priority || null, due_date: task.due_date || null, reminder_time: task.reminder_time || null,
    }))
    if (error) { saveFailed(error); return }
    setTasks(prev => [...prev, { ...task, id, completions: {} }])
  }

  async function updateTask(updated) {
    const { error } = await trackWrite(() => supabase.from('tasks').update({
      name: updated.name, description: updated.description || '', member_id: updated.memberId, days: updated.days,
      priority: updated.priority || null, due_date: updated.due_date || null, reminder_time: updated.reminder_time || null,
    }).eq('id', updated.id))
    if (error) { saveFailed(error); return }
    setTasks(prev => prev.map(t => t.id === updated.id ? { ...t, ...updated } : t))
  }

  async function deleteTask(id) {
    const { error } = await trackWrite(() => supabase.from('tasks').delete().eq('id', id))
    if (error) { saveFailed(error, 'delete'); return }
    setTasks(prev => prev.filter(t => t.id !== id))
  }

  // Tap cycle: nothing -> done -> missed -> nothing. One database call per tap (never delete-then-insert),
  // and a tap on the same cell while a save is running is ignored (no duplicate rows).
  const pendingToggles = useRef(new Set())
  async function toggleComplete(taskId, day) {
    const key = `${taskId}|${day}`
    if (pendingToggles.current.has(key)) return
    const task = tasks.find(t => t.id === taskId)
    if (!task) return
    const { op, status } = nextCompletion(task.completions?.[day])
    pendingToggles.current.add(key)
    try {
      let error
      if (op === 'insert') ({ error } = await supabase.from('completions').insert({ task_id: taskId, day, status }))
      else if (op === 'update') ({ error } = await supabase.from('completions').update({ status }).eq('task_id', taskId).eq('day', day))
      else ({ error } = await supabase.from('completions').delete().eq('task_id', taskId).eq('day', day))
      if (error) { saveFailed(error); return }
      setTasks(prev => applyCompletion(prev, taskId, day, status))
    } finally {
      pendingToggles.current.delete(key)
    }
  }

  async function updateMembers(updatedMembers) {
    const removed = members.filter(m => m.team_id === effTeamId && !updatedMembers.find(u => u.id === m.id))
    const removedIds = removed.map(m => m.id)

    if (removedIds.length > 0) {
      // Keep a copy before anyone is removed; stop if the copy fails and the manager does not confirm.
      const removedTasks = tasks.filter(t => removedIds.includes(t.memberId))
      let saved = []
      try { saved = await completionsFor(removedTasks.map(t => t.id)) } catch (e) {
        console.error(e); toast("Couldn't read the task history, so nothing was removed. Try again."); return
      }
      const ok = await archiveOrAsk('member_removed', removed.map(m => m.name).join(', '), {
        members: removed, tasks: removedTasks.map(({ completions, ...t }) => t), completions: saved,
      })
      if (!ok) return
    }

    const upserts = updatedMembers.map(m => ({ id: m.id, name: m.name, color: m.color, team_id: effTeamId }))
    const { error: uErr } = await supabase.from('members').upsert(upserts)
    if (uErr) { saveFailed(uErr); return }

    if (removedIds.length > 0) {
      // Soft delete (members.removed_at) when the column exists; a real delete otherwise.
      const { error: dErr, cancelled } = await softRemove(supabase, 'members', removedIds, undefined, confirmPermanent(removed.map(m => m.name).join(', ')))
      if (cancelled) { toast('Nobody was removed.'); loadBoard(); return }
      if (dErr) { saveFailed(dErr, 'remove them'); return }
    }

    setMembers(prev => [
      ...prev.filter(m => m.team_id !== effTeamId),
      ...updatedMembers.map(m => ({ ...m, team_id: effTeamId })),
    ])
    setTasks(prev => prev.filter(t => !removedIds.includes(t.memberId)))
  }

  async function addTeam(name) {
    const id = uid()
    const { error } = await supabase.from('teams').insert({ id, name })
    if (error) { saveFailed(error); return }
    setTeams(prev => [...prev, { id, name }])
    setActiveTeamId(id)
  }

  async function renameTeam(id, name) {
    const { error } = await supabase.from('teams').update({ name }).eq('id', id)
    if (error) { saveFailed(error); return }
    setTeams(prev => prev.map(t => t.id === id ? { ...t, name } : t))
  }

  async function resolveIssue(taskId, resolve) {
    const resolved_at = resolve ? new Date().toISOString() : null
    const resolved_by = resolve ? getMyName() || null : null
    let { error } = await trackWrite(() => supabase.from('tasks').update({ resolved_at, resolved_by }).eq('id', taskId))
    // resolved_by is added by supabase/fleet_columns.sql; fall back if that was not run yet.
    if (error && /resolved_by/i.test(error.message || '')) ({ error } = await trackWrite(() => supabase.from('tasks').update({ resolved_at }).eq('id', taskId)))
    if (error) { saveFailed(error); return }
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, resolved_at, resolved_by } : t))
  }

  async function resetWeek() {
    // Only reset tasks belonging to the active team's members. Tasks dated today or later stay.
    const teamMemberIds = members.filter(m => m.team_id === effTeamId).map(m => m.id)
    const teamTasks = tasks.filter(t => teamMemberIds.includes(t.memberId))
    const { clear } = splitForNewWeek(teamTasks, denverToday())
    const teamTaskIds = clear.map(t => t.id)
    if (teamTaskIds.length === 0) { toast('Nothing to clear. Tasks dated today or later are kept.'); return }
    // Save a copy first so a mistake can be undone.
    let saved = []
    try { saved = await completionsFor(teamTaskIds) } catch (e) {
      console.error(e); toast("Couldn't read the task history, so nothing was cleared. Try again."); return
    }
    const team = teams.find(t => t.id === effTeamId)
    const okToDelete = await archiveOrAsk('new_week', `${team?.name || 'Task'} board`, {
      team: team || null,
      tasks: clear.map(({ completions, ...t }) => t),
      completions: saved,
    })
    if (!okToDelete) return
    const { error: cErr } = await supabase.from('completions').delete().in('task_id', teamTaskIds)
    if (cErr) { saveFailed(cErr); return }
    const { error: tErr } = await supabase.from('tasks').delete().in('id', teamTaskIds)
    if (tErr) { saveFailed(tErr); return }

    setTasks(prev => prev.filter(t => !teamTaskIds.includes(t.id)))
    // Week start = Monday of the current Denver week.
    const [y, m, d] = mondayOf(denverToday()).split('-').map(Number)
    setWeekStartForTeam(effTeamId, new Date(y, m - 1, d))
  }

  // Header passes the old tab names; "fleet" means the truck board, "dashboard" a people board.
  function goTab(v) {
    if (v === 'fleet') { if (truckTeamId) setActiveTeamId(truckTeamId); navigate({ view: 'dashboard' }); return }
    if ((v === 'dashboard' || v === 'daily') && isTruckTeam) {
      const other = teams.find(t => t.id !== truckTeamId)
      if (other) setActiveTeamId(other.id)
    }
    navigate({ view: v })
  }

  // ---------- Render ----------
  const needsBoard = !BOARD_FREE_VIEWS.includes(view)
  const gate = needsBoard && boardState !== 'ready'
  const boardProp = { teams, members, tasks, truckTeamName: TRUCK_TEAM_NAME }
  const openEdit = task => { setEditTask(task); setAssignModal(true) }

  function renderView() {
    if (gate) {
      return boardState === 'error'
        ? <div className="err-card" role="alert"><h2>Couldn't load</h2><p>{boardError}</p><div className="err-actions"><button type="button" className="btn btn-primary" onClick={loadBoard}>Retry</button></div></div>
        : <Loading />
    }
    switch (view) {
      case 'attendance': return <Attendance isManager={isManager} />
      case 'leaderboard': return <Leaderboard />
      case 'gauntlet': return <Gauntlet />
      case 'feedback': return <Feedback isManager={showHq} page={fromView.current} onCount={setFeedbackNew} />
      case 'eod': return <EodYard trucks={yardTrucks} tasks={tasks} onReport={() => setReportOpen(true)} isManager={isManager} />
      case 'hq':
        if (!showHq) return null
        return profileId
          ? <Profile employeeId={profileId} isManager={isManager} board={boardProp} hq={hq} onBack={() => goBack({ view: 'hq' })} />
          : <HQ onGoTab={goTab} isManager={isManager} board={boardProp} hq={hq} onViewProfile={id => navigate({ view: 'hq', profileId: id })} />
      case 'dayplan': return <DayPlanner teams={teams} members={members} />
      case 'slc': return <SlcCalendar isManager={isManager} />
      case 'shop': return <ShopManagement isManager={isManager} trucks={yardTrucks} setTasks={setTasks} />
      case 'loco': return <Loco isManager={isManager} />
      case 'pd':
      case 'scenarios':
        return (
          <PdPlanner
            teams={teams} members={members} tasks={tasks} setTasks={setTasks} setMembers={setMembers} isManager={isManager}
            onViewProfile={id => navigate({ view: 'hq', profileId: id })}
          />
        )
      case 'safety': return <Safety isManager={isManager} />
      case 'engine': return isEngine ? <SlcEngine /> : null
      default:
        return isTruckTeam ? (
          <FleetBoard trucks={activeMembers} tasks={activeTasks} isManager={isManager} setTasks={setTasks} onEdit={openEdit} />
        ) : (
          <Dashboard
            members={activeMembers} tasks={activeTasks} view={view} selectedDay={selectedDay}
            onToggle={toggleComplete} onEdit={openEdit} onDelete={deleteTask} onResolve={resolveIssue}
            isManager={isManager} isTruckTeam={isTruckTeam} teamName={activeTeam?.name}
          />
        )
    }
  }

  const title = profileId ? 'Employee record' : (['dashboard', 'daily'].includes(view) && activeTeam?.name) || PAGE_TITLES[view] || 'Team Manager'

  return (
    <div className="app">
      <Header
        view={view}
        setView={setView}
        selectedDay={selectedDay}
        setSelectedDay={setSelectedDay}
        onOpenAssign={() => { setEditTask(null); setAssignModal(true) }}
        onOpenMembers={() => setMembersModal(true)}
        onOpenNotify={() => setNotifyModal(true)}
        onResetWeek={resetWeek}
        isManager={isManager}
        onLogin={loginManager}
        onLogout={logoutManager}
        teams={teams}
        activeTeamId={effTeamId}
        onSelectTeam={setActiveTeamId}
        onAddTeam={addTeam}
        onRenameTeam={renameTeam}
        isTruckTeam={isTruckTeam}
        weekStart={getWeekStartForTeam(effTeamId)}
        theme={theme}
        onToggleTheme={toggleTheme}
        isEngine={isEngine}
        onOpenPalette={() => { setPaletteSeen(true); setPaletteOpen(true) }}
        locked={locked}
        fleetOnly={fleetOnly}
        feedbackNew={feedbackNew}
      />
      <main className="main" id="main">
        {!online && <div className="net-bar" role="status">You are offline. Changes will not save until you reconnect.</div>}
        {/* The profile page prints its own h1; every other page gets one here. */}
        {!profileId && <h1 className="sr-only">{title}</h1>}
        <ErrorBoundary resetKey={hash}>
          <Suspense fallback={<Loading />}>{renderView()}</Suspense>
        </ErrorBoundary>
      </main>
      {reportOpen && (
        <FleetReport trucks={yardTrucks} tasks={yardTasks} setTasks={setTasks} onClose={() => setReportOpen(false)} />
      )}
      <ErrorBoundary resetKey={String(assignModal) + membersModal + notifyModal}>
        <Suspense fallback={null}>
          {assignModal && (
            isTruckTeam ? (!editTask ? (
              <FleetReport trucks={activeMembers} tasks={activeTasks} setTasks={setTasks} onClose={() => setAssignModal(false)} />
            ) : (
              <TruckIssueModal members={activeMembers} task={editTask} onSave={editTask ? updateTask : addTask} onClose={() => setAssignModal(false)} />
            )) : (
              <AssignModal
                members={activeMembers} task={editTask} onSave={editTask ? updateTask : addTask}
                onClose={() => setAssignModal(false)} weekStart={getWeekStartForTeam(effTeamId)}
              />
            )
          )}
          {paletteSeen && showHq && (
            <Palette
              open={paletteOpen}
              onClose={() => setPaletteOpen(false)}
              onGoTab={goTab}
              onGoPerson={id => navigate({ view: 'hq', profileId: id })}
            />
          )}
          {membersModal && <MembersModal members={activeMembers} tasks={activeTasks} teamId={effTeamId} onSave={updateMembers} onRestored={loadBoard} onClose={() => setMembersModal(false)} />}
          {notifyModal && (
            <NotifyModal
              members={uniqueByName(members.filter(m => m.team_id !== truckTeamId))}
              onClose={() => setNotifyModal(false)}
            />
          )}
        </Suspense>
      </ErrorBoundary>
      <InstallPrompt />
      <ToastHost />
    </div>
  )
}
