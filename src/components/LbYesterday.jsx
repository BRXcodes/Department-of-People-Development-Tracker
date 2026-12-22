import React, { useEffect, useMemo, useState } from 'react'
import { fetchRouteDay } from '../leaderboardData'
import { dayResults, yesterdayOf } from '../lbDay'
import { RES_AJS_STANDARD } from '../hqLogic'
import { LbSyncBadge } from './LbParts'
import './LbExtras.css'
const money = v => (v == null ? '—' : `$${Math.round(v).toLocaleString()}`)
const label = d => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
// Yesterday's results, from synced route days. Average price is after crew discounts, like the price chart.
export default function LbYesterday() {
  const [day] = useState(() => yesterdayOf())
  const [state, setState] = useState({ loading: true })
  useEffect(() => {
    let alive = true
    fetchRouteDay(day).then(r => { if (alive) setState({ loading: false, ...r }) })
    return () => { alive = false }
  }, [day])
  const res = useMemo(() => (state.day ? dayResults(state.day.jobs) : null), [state.day])
  if (state.loading) return <div className="hq-loading"><div className="loading-spinner" /><p>Loading yesterday...</p></div>
  if (state.missingTable) return <div className="hq-empty"><strong>Job prices aren't set up yet.</strong><span>Run supabase/route_days.sql, then sync with the Team Manager Sync extension.</span></div>
  if (state.error) return <div className="hq-empty">Couldn't load yesterday: {state.error.message}</div>
  if (!res || res.jobs === 0) return <div className="hq-empty"><strong>No synced jobs for {label(day)}.</strong><span>They appear after a manager opens ops.1800gotjunk.com.</span></div>
  return (
    <div>
      <LbSyncBadge capturedAt={state.day.captured_at} label="Jobs" />
      <h3 style={{ margin: '14px 0 8px', color: 'var(--gray-900)' }}>{label(day)}</h3>
      <div className="lb-day-team">
        <div><b>{res.jobs}</b><small>jobs completed</small></div>
        <div><b>{money(res.ajs)}</b><small>res AJS · {res.resJobs} res jobs</small></div>
        <div><b>{res.known ? res.crewOffCount : '—'}</b><small>{res.known ? `crew discounts · ${money(res.crewOffTotal)} off` : 'discounts not synced'}</small></div>
      </div>
      <ul className="lb-day-list">
        {res.people.map(p => (
          <li key={p.name}>
            <span><b>{p.name}</b><small>{p.resJobs} res job{p.resJobs === 1 ? '' : 's'}{p.crewOffCount ? ` · ${p.crewOffCount} discounted, ${money(p.crewOffTotal)} off` : ''}</small></span>
            <span className={`lb-day-ajs ${p.ajs >= RES_AJS_STANDARD ? 'ok' : 'bad'}`}>{money(p.ajs)}</span>
          </li>
        ))}
      </ul>
      <p className="lb-foot">One day is a small sample. A job counts for everyone on the truck. Goal is ${RES_AJS_STANDARD} res AJS.</p>
    </div>
  )
}
