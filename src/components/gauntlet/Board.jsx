import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  evaluate, insertionDeltas, moveJob, unassign, nudgeJob, findJob, unassignedJobs, timeLabel, jobWindowLabel, DUMP_ESTIMATED,
} from '../../gauntlet/index.js'
import GMap from './GMap.jsx'
import Timeline from './Timeline.jsx'
import CoachMarks from './CoachMarks.jsx'
import { useWide, teamColor, teamShape, teamCode, jobById, hm, signed, jobLabel, dumpLabel } from './gxShared.js'
import './Board.css'

const Lock = () => (
  <svg className="gx-lock" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
    <rect x="3" y="7" width="10" height="7" rx="2" fill="currentColor" />
  </svg>
)

function LoadBar({ peak, cap = 8 }) {
  const over = peak > cap
  return (
    <span className={'gx-load' + (peak >= cap ? ' gx-load--full' : '') + (over ? ' gx-load--over' : '')} aria-label={`Peak load ${Number(peak.toFixed(1))} of ${cap}`}>
      <span className="gx-load-segs" aria-hidden="true">
        {Array.from({ length: cap }, (_, i) => <i key={i} className={i < peak ? 'on' : ''} />)}
      </span>
      <b>{Number(peak.toFixed(1))}/{cap}</b>
    </span>
  )
}

/**
 * Planning board.
 * Props: scenario, plan (starting plan), frozen (curveball stage), onLock(plan, result), lockLabel, pinJobId,
 *   onPlanChange(plan) (after every move and undo, so a run can be saved), tips (show the first-run coach marks).
 * Re-mount with a new `key` to start over with another plan.
 */
export default function Board({ scenario, plan: startPlan, frozen = null, onLock, lockLabel = 'Lock in', pinJobId = null, onPlanChange = null, tips = false }) {
  const opts = useMemo(() => (frozen ? { frozen } : {}), [frozen])
  const [hist, setHist] = useState([startPlan])
  const plan = hist[hist.length - 1]
  const [sel, setSel] = useState(null)
  const [tab, setTab] = useState(() => startPlan.routes.find(r => r.jobIds.length)?.teamId ?? scenario.teams[0].id)
  const [chip, setChip] = useState(null)
  const [live, setLive] = useState('')
  const [view, setView] = useState('list')   // 'list' | 'timeline' | 'map' (the map is always beside the list on wide screens)
  const [showTips, setShowTips] = useState(tips)
  const wide = useWide()
  const rootRef = useRef(null)

  const result = useMemo(() => evaluate(scenario, plan, opts), [scenario, plan, opts])
  // Earliest appointment first (jobs with no window last), then A-Z by city.
  const tray = useMemo(() => [...unassignedJobs(scenario, plan)].sort((a, b) =>
    (a.window?.[0] ?? Infinity) - (b.window?.[0] ?? Infinity) || (a.window?.[1] ?? Infinity) - (b.window?.[1] ?? Infinity)
    || a.city.localeCompare(b.city) || a.id.localeCompare(b.id)), [scenario, plan])
  const slots = useMemo(() => (sel ? insertionDeltas(scenario, plan, sel, opts) : []), [scenario, plan, sel, opts])
  const locked = useMemo(() => new Set(frozen?.lockedJobIds ?? []), [frozen])
  const blocking = result.issues.find(i => i.blocking)
  const selJob = sel ? jobById(scenario, sel) : null
  const selAt = sel ? findJob(plan, sel) : null

  useEffect(() => { if (sel && !jobById(scenario, sel)) setSel(null) }, [scenario, sel])

  const commit = (next, text, kind) => {
    if (!next) return
    const before = result.minutes
    const after = evaluate(scenario, next, opts).minutes
    setHist(h => [...h, next])
    onPlanChange?.(next)
    setChip({ text: `${signed(after - before)} min`, kind: kind === 'neutral' ? 'neutral' : after - before < 0 ? 'good' : after - before > 0 ? 'bad' : 'neutral', k: Date.now() })
    setLive(`${text} Total ${after} minutes, ${after - before >= 0 ? (after - before) + ' more' : (before - after) + ' less'}.`)
    setSel(null)
    if (navigator.vibrate) { try { navigator.vibrate(10) } catch { /* ignore */ } }
  }
  const place = (teamId, index) => {
    const name = scenario.teams.find(t => t.id === teamId).name
    commit(moveJob(plan, sel, teamId, index, opts), `Placed ${jobLabel(selJob)} on ${name}.`, selAt ? 'move' : 'neutral')
    setTab(teamId)
  }
  const sendBack = () => commit(unassign(plan, sel), `Sent ${jobLabel(selJob)} back to the tray.`, 'neutral')
  const nudge = d => commit(nudgeJob(plan, sel, d, opts), `Moved ${jobLabel(selJob)} ${d < 0 ? 'earlier' : 'later'}.`, 'move')
  const undo = () => {
    if (hist.length < 2) return
    setHist(h => h.slice(0, -1)); setSel(null); setChip(null); setLive('Undid the last move.')
    onPlanChange?.(hist[hist.length - 2])
  }
  const pick = id => {
    if (locked.has(id)) return
    setSel(s => (s === id ? null : id))
    const at = findJob(plan, id)
    if (at) setTab(at.teamId)
  }
  const onKey = e => {
    if (e.key === 'Escape') setSel(null)
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo() }
  }

  // Tapping a job on the timeline or the map selects it and goes back to the list, where the slots are.
  const pickFrom = id => { pick(id); if (!wide) setView('list') }
  const slotsFor = teamId => slots.filter(s => s.teamId === teamId && !(selAt && selAt.teamId === teamId && s.index === selAt.index))
  const slotBtn = (team, k, prev) => {
    const s = slots.find(x => x.teamId === team.id && x.index === k)
    if (!s || (selAt && selAt.teamId === team.id && selAt.index === k)) return null
    const late = !s.onTime
    const label = late ? `${s.lateAdded > 0 ? s.lateAdded : s.late} min late` : `${signed(s.delta)} min`
    const extra = !late && s.dumpsDelta > 0 ? ' + dump' : ''
    return (
      <button type="button" key={'slot' + k} data-team={team.id} data-idx={k} className={'gx-slot' + (late ? ' gx-slot--late' : s.delta < 0 ? ' gx-slot--gain' : '')} onClick={() => place(team.id, k)}
        aria-label={`Place ${jobLabel(selJob)} on ${team.name} ${prev ? 'after ' + prev : 'first'}, ${late ? 'would be ' + label : 'adds ' + s.delta + ' minutes'}${extra}`}>
        <span>+ Place here</span><b>{label}{extra}</b>
      </button>
    )
  }

  const renderLane = tr => {
    const team = scenario.teams.find(t => t.id === tr.teamId)
    const color = teamColor(scenario, team.id)
    const peak = Math.max(0, ...tr.stops.map(s => s.load ?? 0))
    const items = []
    let nextIdx = 0
    const slotDone = new Set()
    let prevCity = null
    const pushSlot = () => {
      if (!sel || slotDone.has(nextIdx)) return
      slotDone.add(nextIdx)
      items.push(slotBtn(team, nextIdx, prevCity))
    }
    tr.stops.forEach((s, i) => {
      pushSlot()
      const leg = (
        <div key={'leg' + i} className="gx-leg" aria-hidden="true"><i />{s.driveMin} min {s.midJob ? 'round trip to the dump' : 'drive'}{s.wait > 0 ? ` · wait ${s.wait} min` : ''}</div>
      )
      if (s.kind === 'dump') {
        if (!s.midJob) items.push(leg)
        items.push(
          <div key={'d' + i} className="gx-dump">
            <span className="gx-dump-ico" aria-hidden="true">♻</span>
            <span><b>{dumpLabel(s)}</b><small>{s.midJob ? 'The job is bigger than a truck: fill it, dump, come back and finish' : s.final ? 'Last load, on the way home' : 'Truck is full'} · {timeLabel(s.arrive)}, 20 min{s.midJob ? `, ${s.driveMin} min round trip` : ''}{DUMP_ESTIMATED ? ' · drive time estimated' : ''}</small></span>
          </div>
        )
        return
      }
      const job = jobById(scenario, s.jobId)
      const isLocked = locked.has(job.id)
      const isSel = sel === job.id
      items.push(leg)
      items.push(
        <div key={job.id} className="gx-stop">
          <button type="button" data-job={job.id} className={'gx-job' + (isSel ? ' gx-job--sel' : '') + (isLocked ? ' gx-job--locked' : '') + (s.late > 0 ? ' gx-job--late' : '') + (job.curveball ? ' gx-job--new' : '')}
            style={{ '--gx-team': color }} aria-pressed={isLocked ? undefined : isSel} aria-disabled={isLocked || undefined}
            onClick={() => pick(job.id)}
            aria-label={`${jobLabel(job)}, ${isLocked ? 'already driven, locked' : (isSel ? 'selected' : 'tap to select')}, arrives ${timeLabel(s.arrive)}${s.late > 0 ? ', ' + s.late + ' minutes late' : ''}`}>
            <span className="gx-job-top">
              <b className="gx-job-city">{isLocked && <Lock />}{job.city}</b>
              <span className="gx-chip gx-chip--size">{job.sizeLabel}</span>
              {job.type === 'commercial' && <span className="gx-chip gx-chip--com">Com</span>}
            </span>
            <span className="gx-job-sub">
              {job.window ? <span className="gx-chip gx-chip--win">{jobWindowLabel(job)}</span> : null}
              <span>arr {timeLabel(s.arrive)}</span>
              {s.late > 0 && <span className="gx-chip gx-chip--late">{s.late} min late</span>}
            </span>
          </button>
          {isSel && !isLocked && (
            <div className="gx-acts" role="group" aria-label="Move this job">
              <button type="button" onClick={() => nudge(-1)} disabled={!nudgeJob(plan, sel, -1, opts)}>↑ Earlier</button>
              <button type="button" onClick={() => nudge(1)} disabled={!nudgeJob(plan, sel, 1, opts)}>↓ Later</button>
              <button type="button" onClick={sendBack}>Send back</button>
            </div>
          )}
        </div>
      )
      prevCity = job.city
      nextIdx++
    })
    if (sel) pushSlot()
    if (tr.stops.length) {
      items.push(<div key="ret" className="gx-leg" aria-hidden="true"><i />{tr.returnDrive} min drive</div>)
      items.push(<div key="end" className="gx-endrow"><span>Back at shop</span><b className={tr.overtime ? 'gx-ot' : ''}>{timeLabel(tr.finish)}</b></div>)
    } else if (!sel) {
      items.push(<p key="empty" className="gx-empty">No jobs yet. Tap a job, then place it here.</p>)
    }
    return (
      <section key={tr.teamId} className={'gx-lane' + (tab === tr.teamId ? ' gx-lane--on' : '')} aria-label={team.name} style={{ '--gx-team': color }}>
        <header className="gx-lane-h">
          <span className="gx-lane-name"><i className={'gx-dot gx-dot--' + teamShape(scenario, team.id)} />{team.name}</span>
          <span className="gx-lane-min">{tr.stops.length ? `${tr.minutes} min` : '—'}</span>
          <LoadBar peak={peak} cap={scenario.cap} />
          {tr.dumps > 0 && <span className="gx-chip gx-chip--dump">{tr.dumps} dump{tr.dumps > 1 ? 's' : ''}</span>}
          {tr.wait > 0 && <span className="gx-chip gx-chip--warn">{tr.wait} min waiting</span>}
          {tr.overtime > 0 && <span className="gx-chip gx-chip--warn">{tr.overtime} min overtime</span>}
        </header>
        <div className="gx-start"><span>Shop</span><b>{timeLabel(scenario.startMin)}</b></div>
        <div className="gx-lane-body">{items}</div>
      </section>
    )
  }

  const bestHere = teamId => {
    if (!sel) return null
    const s = slotsFor(teamId)
    if (!s.length) return null
    return Math.min(...s.map(x => x.delta))
  }
  const unPins = tray

  return (
    <div className="gx-board" ref={rootRef} onKeyDown={onKey}>
      <div className="gx-bar">
        <div className="gx-bar-row">
          <div className="gx-total" aria-label={`Total ${result.minutes} minutes`}>
            <small>Total</small>
            <b>{result.minutes}</b><span>min{result.totals.wait > 0 ? ` (incl. ${result.totals.wait} waiting)` : ''}</span>
          </div>
          <span className="gx-spacer" />
          <button type="button" className="gx-btn gx-btn--ghost" onClick={undo} disabled={hist.length < 2}>Undo</button>
          <button type="button" className="gx-btn gx-btn--primary" disabled={!!blocking} onClick={() => onLock(plan, result)}>{lockLabel}</button>
        </div>
        <div className="gx-bar-msg">
        {chip && <span key={chip.k} className={'gx-delta gx-delta--' + chip.kind} aria-hidden="true">{chip.text}</span>}
        {sel && !selAt ? (
          <p className="gx-hint gx-hint--sel"><b>{jobLabel(selJob)}</b> selected. Tap a “+ Place here” slot. <button type="button" className="gx-link" onClick={() => setSel(null)}>Cancel</button></p>
        ) : sel ? (
          <p className="gx-hint gx-hint--sel"><b>Moving {jobLabel(selJob)}.</b> Tap a slot, or use the buttons under the job. <button type="button" className="gx-link" onClick={() => setSel(null)}>Cancel</button></p>
        ) : blocking ? (
          <p className="gx-hint gx-hint--block">{blocking.text}</p>
        ) : (
          <p className="gx-hint gx-hint--ok">Everything is placed and on time. Lock in, or keep improving.</p>
        )}
        </div>
      </div>

      <div className="gx-tray" aria-label="Unassigned jobs">
        <h3>Unassigned <em>{tray.length}</em></h3>
        {tray.length === 0 ? <p className="gx-empty">Every job has a truck.</p> : (
          <div className="gx-tray-list">
            {tray.map(j => (
              <button type="button" key={j.id} data-job={j.id} className={'gx-job gx-job--tray' + (sel === j.id ? ' gx-job--sel' : '') + (j.curveball ? ' gx-job--new' : '')}
                aria-pressed={sel === j.id} onClick={() => pickFrom(j.id)} aria-label={`${jobLabel(j)}${j.window ? ', ' + jobWindowLabel(j) : ''}, ${sel === j.id ? 'selected' : 'tap to select'}`}>
                <span className="gx-job-top"><b className="gx-job-city">{j.city}</b><span className="gx-chip gx-chip--size">{j.sizeLabel}</span>{j.type === 'commercial' && <span className="gx-chip gx-chip--com">Com</span>}</span>
                <span className="gx-job-sub">{j.window ? <span className="gx-chip gx-chip--win">{jobWindowLabel(j)}</span> : <span>Anytime</span>}{j.curveball && <span className="gx-chip gx-chip--new">NEW</span>}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="gx-lanes-wrap">
      <div className="gx-seg gx-views" role="group" aria-label="View">
        <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>List</button>
        <button type="button" aria-pressed={view === 'timeline'} onClick={() => setView('timeline')}>Timeline</button>
        {!wide && <button type="button" aria-pressed={view === 'map'} onClick={() => setView('map')}>Map</button>}
      </div>
      {view === 'timeline' && <Timeline scenario={scenario} result={result} onPick={pickFrom} selectedJobId={sel} />}
      {!wide && view === 'map' && <GMap scenario={scenario} result={result} activeTeam={tab} frozen={frozen} unassignedJobs={unPins} pinJobId={pinJobId} selectedJobId={sel} onPickJob={pickFrom} size="large" />}
      <div className="gx-tabs" role="tablist" aria-label="Trucks" hidden={view !== 'list'}>
        {result.teams.map(tr => {
          const team = scenario.teams.find(t => t.id === tr.teamId)
          const bh = bestHere(tr.teamId)
          return (
            <button type="button" role="tab" key={tr.teamId} aria-selected={tab === tr.teamId} className={'gx-tab' + (tab === tr.teamId ? ' gx-tab--on' : '')}
              style={{ '--gx-team': teamColor(scenario, tr.teamId) }} onClick={() => setTab(tr.teamId)}>
              <span className="gx-tab-n"><i className={'gx-dot gx-dot--' + teamShape(scenario, tr.teamId)} />{teamCode(team)}</span>
              <small>{tr.jobCount} job{tr.jobCount === 1 ? '' : 's'}</small><small>{tr.minutes} min</small>
              {bh !== null && <em className="gx-tab-hint">{signed(bh)}</em>}
            </button>
          )
        })}
      </div>

      <div className="gx-lanes" hidden={view !== 'list'}>{result.teams.map(renderLane)}</div>
      </div>
      {wide && (
        <div className="gx-mapbox">
          <GMap scenario={scenario} result={result} activeTeam={tab} frozen={frozen} unassignedJobs={unPins} pinJobId={pinJobId} selectedJobId={sel} onPickJob={pickFrom} />
        </div>
      )}
      {showTips && view === 'list' && <CoachMarks onDone={() => setShowTips(false)} />}
      <div className="gx-sr" aria-live="polite" role="status">{live}</div>
    </div>
  )
}
