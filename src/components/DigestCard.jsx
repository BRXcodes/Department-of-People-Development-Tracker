import React, { useEffect, useMemo, useState } from 'react'
import { buildDigest, digestText, weekRange, prevWeek } from '../hqDigest'
import { loadDigestInputs } from '../hqExtras'
import { timeAgo } from '../hqInsights'
import { RES_AJS_STANDARD, toDayStr, todayStart } from '../hqLogic'

const usd = n => `$${Math.round(n).toLocaleString('en-US')}`
// "Last week" card for the owner: numbers from data the app already holds, plus one copy-able text.
// Loads only when opened. Manager only (HQ is manager only).
export default function DigestCard({ board, attMembers, attIncidents, safetyMembers, safetyIncidents, coachingLogs, wins }) {
  const [open, setOpen] = useState(false)
  const [inputs, setInputs] = useState(null) // { routeDays, snapshots } | 'error'
  const [copied, setCopied] = useState(false)
  const today = toDayStr(todayStart())
  const range = useMemo(() => weekRange(today), [today])

  useEffect(() => {
    if (!open || inputs) return
    let live = true
    loadDigestInputs(range, prevWeek(range).start).then(r => { if (live) setInputs(r) }).catch(() => { if (live) setInputs('error') })
    return () => { live = false }
  }, [open, inputs, range])

  const truckTeamId = board?.teams?.find(t => t.name === board.truckTeamName)?.id
  const fleetTasks = useMemo(() => {
    if (!board || !truckTeamId) return null
    const trucks = Object.fromEntries((board.members || []).filter(m => m.team_id === truckTeamId).map(m => [m.id, m.name]))
    return (board.tasks || []).filter(t => trucks[t.memberId]).map(t => ({ ...t, truckName: trucks[t.memberId] }))
  }, [board, truckTeamId])

  const digest = useMemo(() => {
    if (!open || !inputs || inputs === 'error') return null
    return buildDigest({ today, routeDays: inputs.routeDays, snapshots: inputs.snapshots, attMembers, attIncidents, safetyIncidents, safetyMembers, fleetTasks, coachingLogs, wins })
  }, [open, inputs, today, attMembers, attIncidents, safetyIncidents, safetyMembers, fleetTasks, coachingLogs, wins])

  async function copy() {
    try { await navigator.clipboard.writeText(digestText(digest)); setCopied(true); setTimeout(() => setCopied(false), 2500) } catch { setCopied(false) }
  }
  const s = digest?.sections || {}
  const capturedAt = s.ops?.capturedAt ? Date.parse(s.ops.capturedAt) : null
  return (
    <section className="hq-panel hq-fold">
      <button type="button" className="hq-fold-head" aria-expanded={open} aria-controls="hq-digest" onClick={() => setOpen(v => !v)}>
        <span className="hq-label">Last week</span>
        <span className={`hq-chev ${open ? 'open' : ''}`} aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
        </span>
      </button>
      {open && (
        <div id="hq-digest" className="hq-fold-body">
          {!inputs && <p className="hq-sub">Loading last week...</p>}
          {inputs === 'error' && <p className="hq-sub">Couldn't load last week. Try again later.</p>}
          {digest && (
            <>
              <p className="hq-sub">{digest.label}{capturedAt ? ` · ops data synced ${timeAgo(capturedAt)}` : ''}{s.ops?.stale ? ' (old: open ops in Chrome to sync)' : ''}</p>
              <ul className="hq-digest-list">
                {s.jobs && (s.jobs.empty
                  ? <li>No synced jobs for this week</li>
                  : <>
                      <li><strong>{s.jobs.jobs}</strong> jobs over {s.jobs.days} days</li>
                      <li>Res AJS <strong>{s.jobs.ajs != null ? usd(s.jobs.ajs) : 'n/a'}</strong> (goal {usd(RES_AJS_STANDARD)}{s.jobs.prevAjs != null ? `, last week ${usd(s.jobs.prevAjs)}` : ''})</li>
                      {s.jobs.discounts.known && <li>Crew discounts: {s.jobs.discounts.count} jobs, {usd(s.jobs.discounts.total)} off</li>}
                    </>)}
                {s.ops && !s.ops.empty && (
                  <li>Month to date: Truck+ {s.ops.truckPlusShare == null ? 'n/a' : `${(s.ops.truckPlusShare * 100).toFixed(1)}%`}, 1/6 or less {s.ops.oneSixthShare == null ? 'n/a' : `${Math.round(s.ops.oneSixthShare * 100)}%`}, NPS {s.ops.nps == null ? 'n/a' : Math.round(s.ops.nps)}, reviews {s.ops.delta ? `${s.ops.delta.reviews >= 0 ? '+' : ''}${s.ops.delta.reviews} this week` : `${s.ops.reviews}`}{s.ops.delta ? '' : ' (no comparison, not synced that week)'}</li>
                )}
                {s.people && <li>Attendance {s.people.attendance}, safety clips {s.people.safety}{s.people.names.length ? ` (${s.people.names.join(', ')})` : ''}. At the limit: {s.people.red}, close: {s.people.yellow}</li>}
                {s.fleet && <li>Fleet: {s.fleet.opened} opened, {s.fleet.closed} fixed, {s.fleet.down} down{s.fleet.downNames.length ? ` (${s.fleet.downNames.join(', ')})` : ''}</li>}
                {s.coaching && <li>{s.coaching.oneOnOnes} 1-on-1s logged, {s.coaching.overdue} follow-ups overdue{s.wins ? `, ${s.wins.count} wins` : ''}</li>}
              </ul>
              <button type="button" className="hq-btn solid" onClick={copy}>{copied ? 'Copied' : 'Copy summary'}</button>
              <p className="hq-sub">Job numbers come from synced routes and have not been checked against ops totals yet.</p>
            </>
          )}
        </div>
      )}
    </section>
  )
}
