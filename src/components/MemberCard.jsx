import React, { useState } from 'react'
import { denverToday } from '../dates'
import { cardStats } from '../pdCardLogic'
import './MemberCard.css'

const DAY_ABBREVS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

function formatDateLabel(dateStr) {
  const d = new Date(dateStr + 'T00:00:00')
  const dayAbbr = DAY_ABBREVS[d.getDay()]
  return `${dayAbbr} ${ordinal(d.getDate())}`
}

const DAY_NAMES_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Heading for a day group, e.g. "Wednesday, Sep 2". "" -> Unscheduled. */
function formatGroupHeading(dateStr) {
  if (!dateStr) return 'Unscheduled'
  const d = new Date(dateStr + 'T00:00:00')
  return `${DAY_NAMES_FULL[d.getDay()]}, ${MONTHS_ABBR[d.getMonth()]} ${d.getDate()}`
}

/**
 * Groups tasks by their earliest (start) day so the card reads as day sections
 * instead of one flat list. Multi-day tasks appear once, under their start day.
 * Groups are ordered chronologically; tasks with no days go last (Unscheduled).
 */
function groupTasksByStartDay(tasks) {
  const groups = new Map()
  for (const task of tasks) {
    const startDay = [...(task.days || [])].sort()[0] || ''
    if (!groups.has(startDay)) groups.set(startDay, [])
    groups.get(startDay).push(task)
  }
  return [...groups.entries()]
    .sort(([a], [b]) => {
      if (a === '') return 1
      if (b === '') return -1
      return a.localeCompare(b)
    })
    .map(([day, dayTasks]) => ({
      day,
      tasks: dayTasks.sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    }))
}

export default function MemberCard({ member, tasks, onToggle, onEdit, onDelete, isManager }) {
  const [expanded, setExpanded] = useState(true)

  const today = denverToday()
  const st = cardStats(tasks, today)
  const completed = st.done, pct = st.pct
  const initials = member.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()

  return (
    <div className="member-card">
      <div className="member-header" onClick={() => setExpanded(e => !e)}>
        <div className="member-avatar" style={{ background: member.color }}>
          {initials}
        </div>
        <div className="member-info">
          <span className="member-name">{member.name}</span>
          <span className="member-task-count">{tasks.length === 0 ? 'Nothing assigned' : st.due === 0 ? `${st.later} planned for later` : `${completed} of ${st.due} done`}
            {st.missed > 0 && <span className="member-missed"> · {st.missed} missed</span>}</span>
        </div>
        <div className="member-progress-wrap">
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <span className="progress-pct">{pct}%</span>
        </div>
        <span className={`expand-icon ${expanded ? 'open' : ''}`}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 12 15 18 9"/>
          </svg>
        </span>
      </div>

      {expanded && (
        <div className="member-tasks">
          {tasks.length === 0 && (
            <p className="no-tasks">No tasks assigned yet.</p>
          )}
          {groupTasksByStartDay(tasks).map(group => (
            <div key={group.day} className="day-group">
              <div className="day-group-head">
                <span className="day-group-dot" />
                {formatGroupHeading(group.day)}
              </div>
              {group.tasks.map(task => (
                <TaskRow key={task.id} task={task} onToggle={onToggle} onEdit={onEdit} onDelete={onDelete} isManager={isManager} />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// Notes the PD planner writes start with "Run Scenario 2 with Name." which repeats the title.
export function taskNotes(task) {
  return String(task.description || '').split('\n').map(l => l.trim()).filter(l => l && !/^(Run .+ with .+\.|Lead the Morning Meeting Training\.)$/.test(l))
}
const STATUS_TXT = { done: 'done', missed: 'missed' }
function TaskRow({ task, onToggle, onEdit, onDelete, isManager }) {
  const [showNotes, setShowNotes] = useState(false)
  const days = task.days || []
  const single = days.length <= 1
  const status = single ? task.completions?.[days[0]] : null
  const notes = taskNotes(task)
  return (
    <div className={`task-row ${status ? `is-${status}` : ''}`}>
      <div className="task-row-top">
        {single && days[0] && (
          <button className={`task-check ${status || ''}`} onClick={() => onToggle(task.id, days[0])}
            aria-label={`${task.name}: ${STATUS_TXT[status] || 'not done'}. Tap to change.`}>
            {status === 'done' ? '✓' : status === 'missed' ? '✗' : ''}
          </button>
        )}
        <span className="task-name">{task.name}</span>
        <div className="task-row-actions">
          {notes.length > 0 && (
            <button className={`task-notes-btn ${showNotes ? 'open' : ''}`} onClick={() => setShowNotes(v => !v)} aria-expanded={showNotes}>Notes</button>
          )}
          {isManager && (
            <span className="task-admin">
              <button className="icon-btn" onClick={() => onEdit(task)} aria-label="Edit task">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                  <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                </svg>
              </button>
              <button className="icon-btn delete" onClick={() => onDelete(task.id)} aria-label="Delete task">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                  <path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
                </svg>
              </button>
            </span>
          )}
        </div>
      </div>
      {showNotes && <ul className="task-notes">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      {!single && (
        <div className="task-days">
          {days.map(day => {
            const st = task.completions?.[day]
            const label = formatDateLabel(day)
            return (
              <button key={day} className={`day-chip ${st || ''}`} onClick={() => onToggle(task.id, day)}
                aria-label={`${label}: ${STATUS_TXT[st] || 'not done'}`}>
                <span>{label}</span>
                {st === 'done' && <span className="check">✓</span>}
                {st === 'missed' && <span className="check">✗</span>}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
