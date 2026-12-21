import React, { useState, useEffect } from 'react'
import { uid, getWeekStartForTeam, setWeekStartForTeam } from './store'
import { supabase } from './supabase'
import Header from './components/Header'
import Dashboard from './components/Dashboard'
import Attendance from './components/Attendance'
import SlcCalendar from './components/SlcCalendar'
import ShopManagement from './components/ShopManagement'
import SlcEngine from './components/SlcEngine'
import Loco from './components/Loco'
import Safety from './components/Safety'
import HQ from './components/HQ'
import Profile from './components/Profile'
import Palette from './components/Palette'
import Leaderboard from './components/Leaderboard'
import FleetBoard from './components/FleetBoard'
import FleetReport from './components/FleetReport'
import EodYard from './components/EodYard'
import DayPlanner from './components/DayPlanner'
import { archiveOrAsk, completionsFor } from './backupData'
import PdPlanner from './components/PdPlanner'
import TodayTomorrow from './components/TodayTomorrow'
import Gauntlet from './components/gauntlet/Gauntlet'
import AssignModal from './components/AssignModal'
import TruckIssueModal from './components/TruckIssueModal'
import MembersModal from './components/MembersModal'
import NotifyModal from './components/NotifyModal'
import './App.css'

const TRUCK_TEAM_NAME = 'Truck Maintenance'

const MANAGER_PASSWORD = 'BOLT' // case-sensitive

export default function App() {
  const [teams, setTeams] = useState([])
  const [activeTeamId, setActiveTeamId] = useState(null)
  const [members, setMembers] = useState([])
  const [tasks, setTasks] = useState([])
  const [view, setView] = useState(() => (sessionStorage.getItem('mgr') === '1' ? 'hq' : sessionStorage.getItem('mgr') === 'fleet' ? 'dashboard' : 'eod'))
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [profileId, setProfileId] = useState(null) // when set, Profile view is shown
  const [selectedDay, setSelectedDay] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  })
  const [assignModal, setAssignModal] = useState(false)
  const [editTask, setEditTask] = useState(null)
  const [membersModal, setMembersModal] = useState(false)
  const [notifyModal, setNotifyModal] = useState(false)
  const [reportOpen, setReportOpen] = useState(false) // Report truck problem, from the EOD page
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [isManager, setIsManager] = useState(() => ['1', 'fleet'].includes(sessionStorage.getItem('mgr')))
  // Fleet login: manager rights, but only the Fleet section is shown.
  const [fleetOnly, setFleetOnly] = useState(() => sessionStorage.getItem('mgr') === 'fleet')
  const [isEngine, setIsEngine] = useState(false) // not persisted — re-prompts each session
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('theme')
    if (saved === 'dark' || saved === 'light') return saved
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })

  // Apply theme to <html> and persist it
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem('theme', theme)
  }, [theme])

  function toggleTheme() {
    setTheme(t => t === 'dark' ? 'light' : 'dark')
  }

  useEffect(() => {
    function onKey(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && isManager && !fleetOnly) {
        e.preventDefault()
        setPaletteOpen(o => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isManager, fleetOnly])

  // A #truck=17 link (saved on a phone or printed in the cab) opens the Fleet board on that truck.
  useEffect(() => {
    const hash = window.location.hash
    if (/eod=\d+/.test(hash)) { setView('eod'); return } // #eod=17: crew phone link to the EOD form
    if (!/truck=\d+/.test(hash)) return
    const truckTeam = teams.find(t => t.name === TRUCK_TEAM_NAME)
    if (truckTeam) { setActiveTeamId(truckTeam.id); setView('dashboard') }
  }, [teams])

  // Load all data on mount
  useEffect(() => {
    loadAll()
  }, [])

  function loginManager(password) {
    // Passwords live in the code (the browser checks them), like 'fleet' and 'engine' below.
    if (password === MANAGER_PASSWORD) {
      sessionStorage.setItem('mgr', '1')
      setIsManager(true)
      setFleetOnly(false)
      setView('hq')
      return true
    }
    if (password.trim().toLowerCase() === 'fleet') {
      sessionStorage.setItem('mgr', 'fleet')
      setIsManager(true)
      setFleetOnly(true)
      const truckTeam = teams.find(t => t.name === TRUCK_TEAM_NAME)
      if (truckTeam) setActiveTeamId(truckTeam.id)
      setView(truckTeam ? 'dashboard' : 'shop')
      return true
    }
    // The same login box unlocks the hidden SLC Engine tab (top-3 leadership).
    // Engine access is state-only, so it re-prompts each session.
    if (password.trim().toLowerCase() === 'engine') {
      setIsEngine(true)
      setView('engine')
      return true
    }
    return false
  }

  function logoutManager() {
    sessionStorage.removeItem('mgr')
    setIsManager(false)
    setFleetOnly(false)
    setIsEngine(false)
    setProfileId(null)
    setView('eod') // locked again: back to the End of Day page
  }

  async function loadAll() {
    setLoading(true)
    setError(null)
    try {
      const [
        { data: teamsData, error: teamErr },
        { data: membersData, error: mErr },
        { data: tasksData, error: tErr },
        { data: completionsData, error: cErr },
      ] = await Promise.all([
        supabase.from('teams').select('*').order('name'),
        supabase.from('members').select('*').order('name'),
        supabase.from('tasks').select('*'),
        supabase.from('completions').select('*'),
      ])

      if (teamErr) throw teamErr
      if (mErr) throw mErr
      if (tErr) throw tErr
      if (cErr) throw cErr

      const tasksWithCompletions = (tasksData || []).map(t => ({
        ...t,
        memberId: t.member_id,
        completions: {},
      }))

      for (const c of completionsData || []) {
        const task = tasksWithCompletions.find(t => t.id === c.task_id)
        if (task) task.completions[c.day] = c.status || 'done'
      }

      const loadedTeams = teamsData || []
      setTeams(loadedTeams)
      setActiveTeamId(prev => {
        if (prev && loadedTeams.find(t => t.id === prev)) return prev
        return loadedTeams[0]?.id ?? null
      })
      setMembers(membersData || [])
      setTasks(tasksWithCompletions)
    } catch (err) {
      setError('Failed to load data. Check your connection.')
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  async function addTask(task) {
    const id = uid()
    const { error } = await supabase.from('tasks').insert({
      id,
      name: task.name,
      description: task.description || '',
      member_id: task.memberId,
      days: task.days,
      priority: task.priority || null,
      due_date: task.due_date || null,
      reminder_time: task.reminder_time || null,
    })
    if (error) { console.error(error); return }
    setTasks(prev => [...prev, { ...task, id, completions: {} }])
  }

  async function updateTask(updated) {
    const { error } = await supabase.from('tasks').update({
      name: updated.name,
      description: updated.description || '',
      member_id: updated.memberId,
      days: updated.days,
      priority: updated.priority || null,
      due_date: updated.due_date || null,
      reminder_time: updated.reminder_time || null,
    }).eq('id', updated.id)
    if (error) { console.error(error); return }
    setTasks(prev => prev.map(t => t.id === updated.id ? { ...t, ...updated } : t))
  }

  async function deleteTask(id) {
    const { error } = await supabase.from('tasks').delete().eq('id', id)
    if (error) { console.error(error); return }
    setTasks(prev => prev.filter(t => t.id !== id))
  }

  async function toggleComplete(taskId, day) {
    const task = tasks.find(t => t.id === taskId)
    if (!task) return
    const current = task.completions?.[day] // undefined, 'done', or 'missed'

    if (!current) {
      // neutral → done
      const { error } = await supabase.from('completions').insert({ task_id: taskId, day, status: 'done' })
      if (error) { console.error(error); return }
      setTasks(prev => prev.map(t => t.id !== taskId ? t : { ...t, completions: { ...t.completions, [day]: 'done' } }))
    } else if (current === 'done') {
      // done → missed
      const { error } = await supabase.from('completions').update({ status: 'missed' })
        .eq('task_id', taskId).eq('day', day)
      if (error) { console.error(error); return }
      setTasks(prev => prev.map(t => t.id !== taskId ? t : { ...t, completions: { ...t.completions, [day]: 'missed' } }))
    } else {
      // missed → neutral (delete)
      const { error } = await supabase.from('completions').delete()
        .eq('task_id', taskId).eq('day', day)
      if (error) { console.error(error); return }
      setTasks(prev => prev.map(t => {
        if (t.id !== taskId) return t
        const newCompletions = { ...t.completions }
        delete newCompletions[day]
        return { ...t, completions: newCompletions }
      }))
    }
  }

  // Simple two-state toggle for the employee Today & Tomorrow view: done <-> clear
  async function toggleDone(taskId, day) {
    const task = tasks.find(t => t.id === taskId)
    if (!task) return
    const isDone = task.completions?.[day] === 'done'

    if (isDone) {
      const { error } = await supabase.from('completions').delete()
        .eq('task_id', taskId).eq('day', day)
      if (error) { console.error(error); return }
      setTasks(prev => prev.map(t => {
        if (t.id !== taskId) return t
        const newCompletions = { ...t.completions }
        delete newCompletions[day]
        return { ...t, completions: newCompletions }
      }))
    } else {
      // Clear any existing row for this day, then insert 'done'. Avoids relying
      // on a unique constraint and works whether the day was unset or 'missed'.
      await supabase.from('completions').delete().eq('task_id', taskId).eq('day', day)
      const { error } = await supabase.from('completions').insert({ task_id: taskId, day, status: 'done' })
      if (error) { console.error(error); return }
      setTasks(prev => prev.map(t => t.id !== taskId ? t : { ...t, completions: { ...t.completions, [day]: 'done' } }))
    }
  }

  async function updateMembers(updatedMembers) {
    // Upsert all members, delete removed ones
    const removedIds = members
      .filter(m => m.team_id === activeTeamId && !updatedMembers.find(u => u.id === m.id))
      .map(m => m.id)

    const upserts = updatedMembers.map(m => ({ id: m.id, name: m.name, color: m.color, team_id: activeTeamId }))
    const { error: uErr } = await supabase.from('members').upsert(upserts)
    if (uErr) { console.error(uErr); return }

    if (removedIds.length > 0) {
      const { error: dErr } = await supabase.from('members').delete().in('id', removedIds)
      if (dErr) { console.error(dErr); return }
    }

    setMembers(prev => [
      ...prev.filter(m => m.team_id !== activeTeamId),
      ...updatedMembers.map(m => ({ ...m, team_id: activeTeamId })),
    ])
    setTasks(prev => prev.filter(t => !removedIds.includes(t.memberId)))
  }

  async function addTeam(name) {
    const id = uid()
    const { error } = await supabase.from('teams').insert({ id, name })
    if (error) { console.error(error); return }
    setTeams(prev => [...prev, { id, name }])
    setActiveTeamId(id)
  }

  async function renameTeam(id, name) {
    const { error } = await supabase.from('teams').update({ name }).eq('id', id)
    if (error) { console.error(error); return }
    setTeams(prev => prev.map(t => t.id === id ? { ...t, name } : t))
  }

  async function resolveIssue(taskId, resolve) {
    const resolved_at = resolve ? new Date().toISOString() : null
    const { error } = await supabase.from('tasks').update({ resolved_at }).eq('id', taskId)
    if (error) { console.error(error); return }
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, resolved_at } : t))
  }

  async function resetWeek() {
    // Only reset tasks belonging to the active team's members
    const teamMembers = members.filter(m => m.team_id === activeTeamId)
    const teamMemberIds = teamMembers.map(m => m.id)
    const teamTaskIds = tasks
      .filter(t => teamMemberIds.includes(t.memberId))
      .map(t => t.id)

    if (teamTaskIds.length === 0) return
    // Save a copy first so a mistake can be undone.
    let saved = []
    try { saved = await completionsFor(teamTaskIds) } catch (e) { console.error(e) }
    const team = teams.find(t => t.id === activeTeamId)
    const okToDelete = await archiveOrAsk('new_week', `${team?.name || 'Task'} board`, {
      team: team || null,
      tasks: tasks.filter(t => teamTaskIds.includes(t.id)).map(({ completions, ...t }) => t),
      completions: saved,
    })
    if (!okToDelete) return
    // Delete completions for these tasks
    const { error: cErr } = await supabase.from('completions').delete().in('task_id', teamTaskIds)
    if (cErr) { console.error(cErr); return }

    // Delete the tasks themselves
    const { error: tErr } = await supabase.from('tasks').delete().in('id', teamTaskIds)
    if (tErr) { console.error(tErr); return }

    setTasks(prev => prev.filter(t => !teamTaskIds.includes(t.id)))
    // Set week start to Monday of the current week
    const now = new Date()
    const day = now.getDay()
    const diff = now.getDate() - day + (day === 0 ? -6 : 1)
    const monday = new Date(now.getFullYear(), now.getMonth(), diff)
    monday.setHours(0, 0, 0, 0)
    setWeekStartForTeam(activeTeamId, monday)
  }

  if (loading) {
    return (
      <div className="app-loading">
        <div className="loading-spinner" />
        <p>Loading...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="app-error">
        <p>{error}</p>
        <button onClick={loadAll}>Retry</button>
      </div>
    )
  }

  const locked = !isManager && !isEngine
  const truckTeamId = teams.find(t => t.name === TRUCK_TEAM_NAME)?.id
  const activeMembers = members.filter(m => m.team_id === activeTeamId)
  const activeMemberIds = new Set(activeMembers.map(m => m.id))
  const activeTasks = tasks.filter(t => activeMemberIds.has(t.memberId))
  const activeTeam = teams.find(t => t.id === activeTeamId)
  const isTruckTeam = activeTeam?.name === TRUCK_TEAM_NAME
  // Fleet login can only be on a Fleet page; anything else shows the truck board.
  const fleetPage = ['eod', 'shop', 'safety'].includes(view) || (['dashboard', 'daily'].includes(view) && isTruckTeam)
  if (fleetOnly && !fleetPage && truckTeamId) {
    if (activeTeamId !== truckTeamId) setActiveTeamId(truckTeamId)
    if (view !== 'dashboard') setView('dashboard')
  }

  return (
    <div className="app">
      <Header
        view={view}
        setView={v => { setView(v); setProfileId(null) }}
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
        activeTeamId={activeTeamId}
        onSelectTeam={setActiveTeamId}
        onAddTeam={addTeam}
        onRenameTeam={renameTeam}
        isTruckTeam={isTruckTeam}
        weekStart={getWeekStartForTeam(activeTeamId)}
        theme={theme}
        onToggleTheme={toggleTheme}
        isEngine={isEngine}
        onOpenPalette={() => setPaletteOpen(true)}
        locked={locked}
        fleetOnly={fleetOnly}
      />
      <main className="main">
        {locked ? (
          // No login: End of Day, the Leaderboard, Attendance (read-only) and the Gauntlet only.
          view === 'gauntlet' ? <Gauntlet /> : view === 'leaderboard' ? <Leaderboard /> : view === 'attendance' ? <Attendance isManager={false} /> : <EodYard trucks={members.filter(m => m.team_id === truckTeamId)} tasks={tasks} onReport={() => setReportOpen(true)} />
        ) : view === 'attendance' ? (
          <Attendance isManager={isManager} />
        ) : view === 'hq' ? (
          !isManager ? null : profileId ? (
            <Profile
              employeeId={profileId}
              isManager={isManager}
              board={{ teams, members, tasks, truckTeamName: TRUCK_TEAM_NAME }}
              onBack={() => setProfileId(null)}
            />
          ) : (
            <HQ
              onGoTab={v => { setView(v); setProfileId(null) }}
              isManager={isManager}
              board={{ teams, members, tasks, truckTeamName: TRUCK_TEAM_NAME }}
              onViewProfile={id => setProfileId(id)}
            />
          )
        ) : view === 'dayplan' ? (
          <DayPlanner teams={teams} members={members} />
        ) : view === 'slc' ? (
          <SlcCalendar isManager={isManager} />
        ) : view === 'shop' ? (
          <ShopManagement isManager={isManager} />
        ) : view === 'loco' ? (
          <Loco isManager={isManager} />
        ) : view === 'pd' || view === 'scenarios' ? (
          <PdPlanner
            teams={teams}
            members={members}
            tasks={tasks}
            setTasks={setTasks}
            setMembers={setMembers}
            isManager={isManager}
            onViewProfile={id => { setView('hq'); setProfileId(id) }}
          />
        ) : view === 'eod' ? (
          <EodYard trucks={members.filter(m => m.team_id === truckTeamId)} tasks={tasks} onReport={() => setReportOpen(true)} isManager={isManager} />
        ) : view === 'leaderboard' ? (
          <Leaderboard />
        ) : view === 'safety' ? (
          <Safety isManager={isManager} />
        ) : view === 'engine' ? (
          isEngine ? <SlcEngine /> : null
        ) : view === 'gauntlet' ? (
          <Gauntlet />
        ) : isTruckTeam ? (
          <FleetBoard
            trucks={activeMembers}
            tasks={activeTasks}
            isManager={isManager}
            setTasks={setTasks}
            onEdit={task => { setEditTask(task); setAssignModal(true) }}
          />
        ) : !isManager ? (
          <TodayTomorrow members={activeMembers} tasks={activeTasks} onToggle={toggleDone} />
        ) : (
          <Dashboard
            members={activeMembers}
            tasks={activeTasks}
            view={view}
            selectedDay={selectedDay}
            onToggle={toggleComplete}
            onEdit={(task) => { setEditTask(task); setAssignModal(true) }}
            onDelete={deleteTask}
            onResolve={resolveIssue}
            isManager={isManager}
            isTruckTeam={isTruckTeam}
            teamName={activeTeam?.name}
          />
        )}
      </main>
      {reportOpen && (
        <FleetReport
          trucks={members.filter(m => m.team_id === truckTeamId)}
          tasks={tasks.filter(t => members.some(m => m.id === t.memberId && m.team_id === truckTeamId))}
          setTasks={setTasks}
          onClose={() => setReportOpen(false)}
        />
      )}
      {assignModal && (
        isTruckTeam ? (!editTask ? (
          <FleetReport
            trucks={activeMembers}
            tasks={activeTasks}
            setTasks={setTasks}
            onClose={() => setAssignModal(false)}
          />
        ) : (
          <TruckIssueModal
            members={activeMembers}
            task={editTask}
            onSave={editTask ? updateTask : addTask}
            onClose={() => setAssignModal(false)}
          />
        )
        ) : (
          <AssignModal
            members={activeMembers}
            task={editTask}
            onSave={editTask ? updateTask : addTask}
            onClose={() => setAssignModal(false)}
            weekStart={getWeekStartForTeam(activeTeamId)}
          />
        )
      )}
      <Palette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onGoTab={v => { setProfileId(null); setView(v) }}
        onGoPerson={id => { setView('hq'); setProfileId(id) }}
      />
      {membersModal && (
        <MembersModal
          members={activeMembers}
          onSave={updateMembers}
          onClose={() => setMembersModal(false)}
        />
      )}
      {notifyModal && (
        <NotifyModal
          members={(() => {
            const truckTeamId = teams.find(t => t.name === TRUCK_TEAM_NAME)?.id
            const nonTruck = members.filter(m => m.team_id !== truckTeamId)
            const seen = new Set()
            return nonTruck.filter(m => {
              if (seen.has(m.name)) return false
              seen.add(m.name)
              return true
            })
          })()}
          onClose={() => setNotifyModal(false)}
        />
      )}
    </div>
  )
}
