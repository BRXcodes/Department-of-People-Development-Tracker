import React, { useEffect, useRef, useState } from 'react'
import './Header.css'
import './Modal.css'
import { exportAll, downloadJson } from '../backupData'
import { useToday, denverToday, addDays, dowOf } from '../dates'
import { bottomItems } from '../nav'
import BottomNav from './BottomNav'

const TRUCK_TEAM_NAME = 'Truck Maintenance'

export default function Header({ view, setView, selectedDay, setSelectedDay, onOpenAssign, onOpenMembers, onOpenNotify, onResetWeek, isManager, onLogin, onLogout, teams, activeTeamId, onSelectTeam, onAddTeam, onRenameTeam, isTruckTeam, weekStart, theme, onToggleTheme, isEngine, onOpenPalette, locked = false, fleetOnly = false, feedbackNew = 0 }) {
  const today = useToday()
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [loginModal, setLoginModal] = useState(false)
  const [password, setPassword] = useState('')
  const [loginError, setLoginError] = useState(false)
  const [addTeamModal, setAddTeamModal] = useState(false)
  const [newTeamName, setNewTeamName] = useState('')
  const [renamingTeamId, setRenamingTeamId] = useState(null)
  const [renameValue, setRenameValue] = useState('')
  const [backup, setBackup] = useState(null) // progress text while downloading a backup
  // Tab strip: fade the edge when more tabs are hidden off to the side (phones).
  const tabsRef = useRef(null)
  const [tabFade, setTabFade] = useState({ left: false, right: false })
  useEffect(() => {
    const el = tabsRef.current
    if (!el) return
    // Only update when the answer changes; setting a new object every time would re-render forever.
    const check = () => {
      const left = el.scrollLeft > 4, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
      setTabFade(f => (f.left === left && f.right === right ? f : { left, right }))
    }
    check()
    el.addEventListener('scroll', check, { passive: true })
    window.addEventListener('resize', check)
    return () => { el.removeEventListener('scroll', check); window.removeEventListener('resize', check) }
  }, [view, activeTeamId, teams.length, locked, fleetOnly])
  // Keep the selected tab in view when switching pages.
  useEffect(() => {
    tabsRef.current?.querySelector('.sub-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [view, activeTeamId])

  // Escape closes the drawer and whichever dialog is open.
  useEffect(() => {
    const onKey = e => {
      if (e.key !== 'Escape') return
      if (loginModal) { setLoginModal(false); setPassword(''); setLoginError(false) }
      else if (addTeamModal) { setAddTeamModal(false); setNewTeamName('') }
      else if (confirmReset) setConfirmReset(false)
      else if (menuOpen) setMenuOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [loginModal, addTeamModal, confirmReset, menuOpen])

  // ---------- Sections: 5 groups instead of 11 flat tabs ----------
  const truckTeam = teams.find(t => t.name === TRUCK_TEAM_NAME)
  const taskTeams = teams.filter(t => t.id !== truckTeam?.id)
  const [lastTaskTeamId, setLastTaskTeamId] = useState(null)

  // locked: no manager login yet, so the only page is End of Day.
  const section = view === 'gauntlet' ? 'gauntlet'
    : view === 'engine' ? 'engine'
    : locked ? (['leaderboard', 'attendance', 'feedback'].includes(view) ? view : 'eod') :
    ['hq', 'attendance', 'leaderboard', 'feedback'].includes(view) ? 'people'
    : ['shop', 'eod', 'safety'].includes(view) ? 'fleet'
    : ['pd', 'scenarios'].includes(view) ? 'pd'
    : ['slc', 'dayplan', 'loco'].includes(view) ? 'planning'
    : view === 'engine' ? 'engine'
    : isTruckTeam ? 'fleet'
    : 'tasks'

  // Board actions (Assign Task, New Week, Team/Trucks) only make sense on a task or truck board.
  const onBoard = ['dashboard', 'daily'].includes(view) && (section === 'tasks' || section === 'fleet')

  const sections = locked ? [{ key: 'eod', label: 'End of Day' }, { key: 'leaderboard', label: 'Leaderboard' }, { key: 'attendance', label: 'Attendance' }, { key: 'gauntlet', label: 'Gauntlet' }, { key: 'feedback', label: 'Feedback' }, ...(isEngine ? [{ key: 'engine', label: 'The SLC Engine' }] : [])] : fleetOnly ? [{ key: 'fleet', label: 'Fleet' }, { key: 'feedback', label: 'Feedback' }] : [
    { key: 'people', label: isManager ? 'HQ' : 'People' },
    { key: 'pd', label: 'People Dev' },
    { key: 'tasks', label: 'Tasks' },
    { key: 'fleet', label: 'Fleet' },
    { key: 'planning', label: 'Planning' },
    { key: 'gauntlet', label: 'Gauntlet' },
    ...(isEngine ? [{ key: 'engine', label: 'The SLC Engine' }] : []),
  ]

  function selectTaskTeam(id) {
    setLastTaskTeamId(id)
    onSelectTeam(id)
    const team = teams.find(t => t.id === id)
    if (!['dashboard', 'daily'].includes(view)) setView('dashboard')
  }

  function goSection(key) {
    if (key === 'eod') { setView('eod'); return }
    if (key === 'feedback') { setView('feedback'); return }
    if (key === 'leaderboard') { setView('leaderboard'); return }
    if (key === 'attendance' && locked) { setView('attendance'); return }
    if (key === 'gauntlet') { setView('gauntlet'); return }
    if (key === 'people') setView(isManager ? 'hq' : 'attendance')
    if (key === 'tasks') {
      const keep = taskTeams.find(t => t.id === activeTeamId)
      const target = keep?.id ?? taskTeams.find(t => t.id === lastTaskTeamId)?.id ?? taskTeams[0]?.id
      if (target) onSelectTeam(target)
      setView('dashboard')
    }
    if (key === 'fleet') {
      if (truckTeam) { onSelectTeam(truckTeam.id); setView('dashboard') } else setView('shop')
    }
    if (key === 'planning') setView('dayplan')
    if (key === 'pd') setView('pd')
    if (key === 'engine') setView('engine')
  }

  const subTabs = locked ? [] :
    section === 'people' ? [
      ...(isManager ? [{ key: 'hq', label: 'Overview', active: view === 'hq', go: () => setView('hq') }] : []),
      { key: 'attendance', label: 'Attendance', active: view === 'attendance', go: () => setView('attendance') },
      { key: 'leaderboard', label: 'Leaderboard', active: view === 'leaderboard', go: () => setView('leaderboard') },
      ...(isManager ? [{ key: 'feedback', label: 'Feedback', badge: feedbackNew, active: view === 'feedback', go: () => setView('feedback') }] : []),
    ]
    : section === 'tasks' ? taskTeams.map(t => ({
      key: t.id, teamId: t.id, label: t.name, renamable: true,
      active: t.id === activeTeamId, go: () => selectTaskTeam(t.id),
    }))
    : section === 'fleet' ? [
      ...(truckTeam ? [{ key: 'trucks', teamId: truckTeam.id, label: truckTeam.name, renamable: true, active: isTruckTeam && !['shop', 'eod', 'safety'].includes(view), go: () => { onSelectTeam(truckTeam.id); setView('dashboard') } }] : []),
      { key: 'eod', label: 'End of Day', active: view === 'eod', go: () => setView('eod') },
      { key: 'shop', label: 'Shop Management', active: view === 'shop', go: () => setView('shop') },
      { key: 'safety', label: 'Safety', active: view === 'safety', go: () => setView('safety') },
    ]
    : section === 'pd' ? []
    : section === 'planning' ? [
      { key: 'dayplan', label: 'Day Planner', active: view === 'dayplan', go: () => setView('dayplan') },
      { key: 'slc', label: 'SLC Calendar', active: view === 'slc', go: () => setView('slc') },
      { key: 'loco', label: 'Commercial', active: view === 'loco', go: () => setView('loco') },
    ]
    : []

  function handleAddTeam(e) {
    e.preventDefault()
    const name = newTeamName.trim()
    if (!name) return
    onAddTeam(name)
    setNewTeamName('')
    setAddTeamModal(false)
  }

  function startRename(team) {
    setRenamingTeamId(team.id)
    setRenameValue(team.name)
  }

  function handleRename(e) {
    e.preventDefault()
    const name = renameValue.trim()
    if (name) onRenameTeam(renamingTeamId, name)
    setRenamingTeamId(null)
  }

  function handleResetClick() { setConfirmReset(true); setMenuOpen(false) }
  function handleResetConfirm() { onResetWeek(); setConfirmReset(false) }

  function handleLoginSubmit(e) {
    e.preventDefault()
    const ok = onLogin(password)
    if (ok) {
      setLoginModal(false)
      setPassword('')
      setLoginError(false)
    } else {
      setLoginError(true)
    }
  }

  const ICONS = {
    people: <><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></>,
    tasks: <><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></>,
    fleet: <><rect x="1" y="6" width="14" height="11" rx="1"/><path d="M15 9h4l3 4v4h-7z"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></>,
    planning: <><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></>,
    engine: <><path d="M13 2 3 14h9l-1 8 10-12h-9z"/></>,
    pd: <><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/></>,
    attendance: <><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="m9 16 2 2 4-4"/></>,
    leaderboard: <><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></>,
    gauntlet: <><path d="M5 21V4" /><path d="M5 4h13l-3 4 3 4H5" /></>,
    feedback: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
    eod: <><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></>,
  }
  const Icon = ({ name, size = 18 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>
  )
  const LockIcon = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
    </svg>
  )
  const activeTeam = teams.find(t => t.id === activeTeamId)
  const isOps = !!activeTeam?.name.toLowerCase().includes('operation')
  const pageTitle = sections.find(x => x.key === section)?.label || ''
  const nav = fn => () => { fn(); setMenuOpen(false) }

  // Board actions shown in the top bar (desktop) and the drawer (mobile)
  const boardActions = !onBoard ? null : isTruckTeam ? (
    <>
      {isManager && <button className="btn btn-ghost" onClick={nav(onOpenMembers)}>Trucks</button>}
      <button className="btn btn-primary" onClick={nav(onOpenAssign)}>+ Report problem</button>
    </>
  ) : isManager ? (
    <>
      <button className="btn btn-ghost" onClick={nav(onOpenMembers)}>Team</button>
      <button className="btn btn-ghost" onClick={nav(handleResetClick)}>New Week</button>
      <button className="btn btn-primary" onClick={nav(onOpenAssign)}>+ Assign Task</button>
    </>
  ) : null

  // Phone bottom bar: which tab is lit, and what a tap does.
  const bottomActive = (isManager && fleetOnly) ? (['dashboard', 'daily'].includes(view) ? 'trucks' : view)
    : isManager ? ({ people: 'hq', tasks: 'tasks', fleet: 'fleet', planning: 'planning' }[section] || 'more')
    : section
  function goBottom(it) {
    if (it.more) { setMenuOpen(true); return }
    if (isManager && fleetOnly) { if (it.key === 'trucks') goSection('fleet'); else setView(it.view); return }
    if (isManager) { goSection({ hq: 'people' }[it.key] || it.key); return }
    goSection(it.key)
  }

  return (
  <>
    <aside id="main-sidebar" className={`sidebar ${menuOpen ? 'open' : ''}`} aria-label="Main navigation">
      <div className="sb-brand">
        <div className="brand-icon">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
            <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
          </svg>
        </div>
        <div className="sb-brand-text">
          <span className="sb-brand-title">Salt Lake City</span>
          <span className="sb-brand-sub">1-800-GOT-JUNK</span>
        </div>
      </div>

      {isManager && !fleetOnly && (
        <button className="sb-search" onClick={nav(onOpenPalette)}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <span>Search</span>
          <kbd>⌘K</kbd>
        </button>
      )}

      <nav className="sb-nav section-tabs">
        {sections.map(sec => (
          <div key={sec.key} className={`team-tab sb-item ${section === sec.key ? 'active' : ''}`}>
            <button className="team-tab-btn sb-item-btn" onClick={nav(() => goSection(sec.key))} aria-current={section === sec.key ? 'page' : undefined}>
              <Icon name={sec.key} />
              <span>{sec.label}</span>
            </button>
          </div>
        ))}
      </nav>

      {boardActions && <div className="sb-board mobile-only">{boardActions}</div>}

      <div className="sb-footer">
        <button className="sb-foot-btn" onClick={onToggleTheme} aria-label="Toggle dark mode">
          {theme === 'dark' ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4"/></svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
          )}
          <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
        </button>
        {isManager && !fleetOnly && (
          <button className="sb-foot-btn" disabled={!!backup} onClick={async () => {
            try {
              const data = await exportAll(t => setBackup(t))
              downloadJson(data, `team-manager-backup-${denverToday()}.json`)
            } catch (e) { window.alert(`Backup failed: ${e.message}`) }
            setBackup(null)
          }} title="Download every table as one file">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            <span>{backup ? `Backing up ${backup}` : 'Download backup'}</span>
          </button>
        )}
        {isManager ? (
          <button className="sb-foot-btn" onClick={nav(onLogout)}><LockIcon /><span>Lock manager</span></button>
        ) : (
          <button className="sb-foot-btn" onClick={nav(() => setLoginModal(true))}><LockIcon /><span>Manager login</span></button>
        )}
      </div>
    </aside>
    {menuOpen && <div className="sb-scrim" onClick={() => setMenuOpen(false)} />}

    <header className="header topbar">
      <div className="tb-row">
        <button className="hamburger" onClick={() => setMenuOpen(m => !m)} aria-label="Open menu" aria-expanded={menuOpen} aria-controls="main-sidebar">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
        </button>
        <span className={`tb-title ${subTabs.length ? '' : 'solo'}`}>{pageTitle}</span>

        <div ref={tabsRef} className={`sub-tabs ${tabFade.right ? 'fade-right' : ''} ${tabFade.left ? 'fade-left' : ''}`} role="tablist">
          {subTabs.map(t => (
            <div key={t.key} className={`sub-tab ${t.active ? 'active' : ''}`}>
              {renamingTeamId && renamingTeamId === t.teamId ? (
                <form onSubmit={handleRename} className="team-rename-form">
                  <input className="team-rename-input" value={renameValue} onChange={e => setRenameValue(e.target.value)} autoFocus onBlur={handleRename} />
                </form>
              ) : (
                <>
                  <button className="sub-tab-btn" role="tab" aria-selected={t.active} onClick={t.go}>{t.label}{t.badge > 0 && <b className="sub-badge" aria-label={`${t.badge} new`}>{t.badge}</b>}</button>
                  {t.renamable && isManager && t.active && (
                    <button className="team-tab-rename" onClick={() => startRename(teams.find(x => x.id === t.teamId))} title="Rename team" aria-label="Rename team">
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                      </svg>
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
          {section === 'tasks' && isManager && (
            <button className="team-tab-add" onClick={() => setAddTeamModal(true)} title="Add team">+ New Team</button>
          )}
        </div>

        <div className="tb-actions">
          {locked && (
            <button className="btn btn-ghost" onClick={() => setLoginModal(true)}>
              <LockIcon /> Manager login
            </button>
          )}
          {boardActions && <div className="tb-board desktop-only">{boardActions}</div>}
          {!locked && !fleetOnly && <button className="btn btn-ghost btn-icon" onClick={onOpenNotify} title="Reminders" aria-label="Reminders">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
          </button>}
        </div>
      </div>

      {section === 'tasks' && (isManager || isOps) && (
        <div className="tb-row tb-row2">
          <div className="view-toggle seg">
            {isManager ? (
              <>
                <button className={`toggle-btn ${view === 'dashboard' ? 'active' : ''}`} onClick={() => setView('dashboard')}>Weekly Overview</button>
                <button className={`toggle-btn ${view === 'daily' ? 'active' : ''}`} onClick={() => setView('daily')}>Daily Check-in</button>
              </>
            ) : (
              <button className="toggle-btn active" onClick={() => setView('dashboard')}>Today &amp; Tomorrow</button>
            )}
          </div>
          {isManager && view === 'daily' && (
            <div className="day-picker">
              {Array.from({ length: 7 }, (_, i) => {
                const dateStr = addDays(today, i)
                const dayAbbr = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dowOf(dateStr)]
                return (
                  <button key={dateStr} className={`day-btn ${selectedDay === dateStr ? 'active' : ''}`} onClick={() => setSelectedDay(dateStr)}>
                    {dayAbbr} {Number(dateStr.slice(8))}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}
    </header>

    <BottomNav items={bottomItems({ isManager, fleetOnly, isEngine })} activeKey={bottomActive} onGo={goBottom} badges={{ hq: isManager ? feedbackNew : 0 }} />

    {confirmReset && (
      <div className="modal-overlay" onClick={() => setConfirmReset(false)}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="dlg-reset" style={{ maxWidth: 400 }} onClick={e => e.stopPropagation()}>
          <div className="modal-header">
            <h2 id="dlg-reset">Start New Week?</h2>
            <button className="modal-close" aria-label="Close" onClick={() => setConfirmReset(false)}>✕</button>
          </div>
          <div className="modal-body">
            <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.6 }}>
              This clears this board's tasks and check-offs. Team members stay.
            </p>
            {activeTeam?.name === 'People Development' && (
              <p style={{ fontSize: 13, color: 'var(--gray-500)', lineHeight: 1.5, marginTop: 8 }}>
                To also remove the week's scenarios and morning meetings from People Dev, the Scenarios tab and the Day Planner, use <b>Discard week</b> on People Dev › Planner.
              </p>
            )}
          </div>
          <div className="modal-footer">
            <button className="btn-cancel" onClick={() => setConfirmReset(false)}>Cancel</button>
            <button className="btn-confirm" onClick={handleResetConfirm}>Yes, Start New Week</button>
          </div>
        </div>
      </div>
    )}

    {loginModal && (
      <div className="modal-overlay" onClick={() => { setLoginModal(false); setPassword(''); setLoginError(false) }}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="dlg-login" style={{ maxWidth: 360 }} onClick={e => e.stopPropagation()}>
          <div className="modal-header">
            <h2 id="dlg-login">Manager Login</h2>
            <button className="modal-close" aria-label="Close" onClick={() => { setLoginModal(false); setPassword(''); setLoginError(false) }}>✕</button>
          </div>
          <form onSubmit={handleLoginSubmit}>
            <div className="modal-body">
              <label className="field-label" htmlFor="mgr-pw">Password</label>
              <input
                id="mgr-pw"
                autoComplete="current-password"
                className={`field-input ${loginError ? 'input-error' : ''}`}
                type="password"
                value={password}
                onChange={e => { setPassword(e.target.value); setLoginError(false) }}
                placeholder="Enter manager password"
                autoFocus
              />
              {loginError && <p className="error-msg">Incorrect password</p>}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn-cancel" onClick={() => { setLoginModal(false); setPassword(''); setLoginError(false) }}>Cancel</button>
              <button type="submit" className="btn-confirm">Unlock</button>
            </div>
          </form>
        </div>
      </div>
    )}

    {addTeamModal && (
      <div className="modal-overlay" onClick={() => { setAddTeamModal(false); setNewTeamName('') }}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="dlg-team" style={{ maxWidth: 360 }} onClick={e => e.stopPropagation()}>
          <div className="modal-header">
            <h2 id="dlg-team">Add New Team</h2>
            <button className="modal-close" aria-label="Close" onClick={() => { setAddTeamModal(false); setNewTeamName('') }}>✕</button>
          </div>
          <form onSubmit={handleAddTeam}>
            <div className="modal-body">
              <label className="field-label" htmlFor="team-name">Team Name</label>
              <input
                id="team-name"
                className="field-input"
                type="text"
                value={newTeamName}
                onChange={e => setNewTeamName(e.target.value)}
                placeholder="e.g. Sales Team"
                autoFocus
              />
            </div>
            <div className="modal-footer">
              <button type="button" className="btn-cancel" onClick={() => { setAddTeamModal(false); setNewTeamName('') }}>Cancel</button>
              <button type="submit" className="btn-confirm">Create Team</button>
            </div>
          </form>
        </div>
      </div>
    )}
  </>
  )
}
