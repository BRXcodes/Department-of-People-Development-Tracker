import React from 'react'
import { syncStatus } from '../lbLogic'
import { sparkline } from '../leaderboardTrends'
import { RES_AJS_STANDARD } from '../hqLogic'
import './LbExtras.css'
// Freshness banner. `capturedAt` = when ops stats were synced; `routesAt` (optional) = when job prices were.
// Exported so HQ and PD Planner can show the same banner. onRefresh (optional) adds a Refresh button.
export function LbSyncBadge({ capturedAt, routesAt, onRefresh, label = 'Stats' }) {
  const s = syncStatus(capturedAt)
  const icon = s.level === 'ok' ? '✓' : '⚠'
  const advice = s.level === 'stale' ? ' Ask a manager to open ops.1800gotjunk.com.' : s.level === 'old' ? ' May be out of date.' : ''
  const r = routesAt ? syncStatus(routesAt) : null
  return (
    <div className={`lb-sync ${s.level}`} role={s.level === 'ok' ? 'status' : 'alert'}>
      <span>{icon} {label === 'Stats' ? s.text : s.text.replace('Stats', label)}.{advice}{r && r.level !== 'ok' ? ` Job prices: ${r.text.replace('Stats from ', 'from ')}.` : ''}</span>
      {onRefresh && <button type="button" onClick={onRefresh}>Refresh</button>}
    </div>
  )
}
// Rank and res AJS movement since the baseline day. Words for screen readers, arrows for sighted users.
export function TrendBadge({ trend }) {
  if (!trend) return null
  const a = Math.round(trend.deltaAjs ?? 0), r = trend.deltaRank
  if (!a && !r) return <span className="lb-trend"><span className="flat" title={`No change since ${trend.sinceLabel}`}>– steady</span></span>
  return (
    <span className="lb-trend">
      {a !== 0 && <span className={a > 0 ? 'up' : 'down'}><span aria-hidden="true">{a > 0 ? '▲' : '▼'} ${Math.abs(a).toLocaleString()}</span><span className="sr-only">Res AJS {a > 0 ? 'up' : 'down'} ${Math.abs(a)} since {trend.sinceLabel}</span></span>}
      {r ? <span className={r > 0 ? 'up' : 'down'}><span aria-hidden="true">{r > 0 ? '▲' : '▼'}{Math.abs(r)}</span><span className="sr-only">{r > 0 ? 'Up' : 'Down'} {Math.abs(r)} places since {trend.sinceLabel}</span></span> : null}
    </span>
  )
}
export function Spark({ points }) {
  const s = sparkline(points, RES_AJS_STANDARD)
  if (!s) return null
  return (
    <svg className="lb-spark" viewBox={`0 0 ${s.w} ${s.h}`} role="img" aria-label={`Res AJS each day this month, from $${Math.round(points[0].resAjs)} to $${Math.round(points[points.length - 1].resAjs)}. Dashed line is $${RES_AJS_STANDARD}.`}>
      <line x1="0" x2={s.w} y1={s.standardY} y2={s.standardY} />
      <polyline points={s.line} />
    </svg>
  )
}
