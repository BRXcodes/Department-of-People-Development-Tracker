import React, { useState } from 'react'
import { CITY_COORDS, DUMP_SITES, SHOP_CITY } from '../../gauntlet/index.js'
import { project, ringOffset, MAP_W, MAP_H } from '../../gauntlet/mapLogic.js'
import { MAP_LAYERS, ROADS, lakePath, arrowAt } from '../../gauntlet/mapLayers.js'
import { truckAt, progressAt } from '../../gauntlet/timeline.js'
import { teamColor, teamShape, teamCode, jobById, dumpLabel } from './gxShared.js'

function Marker({ shape, x, y, r = 7.5, fill, children, dim, sel }) {
  let el
  if (shape === 'square') el = <rect x={x - r} y={y - r} width={2 * r} height={2 * r} rx="3" />
  else if (shape === 'triangle') el = <polygon points={`${x},${y - r - 1.5} ${x + r + 1.5},${y + r - 1.5} ${x - r - 1.5},${y + r - 1.5}`} />
  else if (shape === 'hex') el = <polygon points={[0, 1, 2, 3, 4, 5].map(i => `${x + (r + 1) * Math.cos(Math.PI / 3 * i)},${y + (r + 1) * Math.sin(Math.PI / 3 * i)}`).join(' ')} />
  else el = <circle cx={x} cy={y} r={r} />
  return (
    <g className={'gx-mk' + (dim ? ' gx-mk--dim' : '') + (sel ? ' gx-mk--sel' : '')} fill={fill}>
      {sel && <circle className="gx-mk-ring" cx={x} cy={y} r={r + 5} />}
      {el}
      <text x={x} y={y + 0.5} className="gx-mk-n">{children}</text>
    </g>
  )
}

/**
 * Dependency-free SVG map.
 * Props: scenario, result (evaluate() result), activeTeam (others fade), size 'compact' | 'large',
 *   frozen (curveball stage: driven legs solid, the rest dashed), unassignedJobs (grey dots), pinJobId (curveball job),
 *   selectedJobId (ringed), title (accessible name),
 *   onPickJob(jobId) (tap a pin to select that job), replay { clock, timeline } (truck dots + jobs not yet served are faded).
 */
export default function GMap({ scenario, result, activeTeam = null, size = 'compact', frozen = null, unassignedJobs = [], pinJobId = null, selectedJobId = null, title = 'Map of today\'s routes', onPickJob = null, replay = null }) {
  const [roads, setRoads] = useState(true)
  const jobs = scenario.jobs
  // How many markers share each city, for the little ring offset.
  const counts = {}, seen = {}
  const bump = c => { counts[c] = (counts[c] || 0) + 1 }
  const teams = result?.teams ?? []
  teams.forEach(t => t.stops.forEach(s => bump(s.city)))
  unassignedJobs.forEach(j => bump(j.city))
  const pos = city => {
    const base = project(city)
    if (!base) return [0, 0]
    seen[city] = (seen[city] ?? -1) + 1
    const [dx, dy] = ringOffset(seen[city], counts[city] || 1)
    return [base[0] + dx, base[1] + dy]
  }
  const shop = project(SHOP_CITY)
  const used = new Set([SHOP_CITY, ...teams.flatMap(t => t.stops.map(s => s.city)), ...unassignedJobs.map(j => j.city)])
  // Thin the labels: skip a city whose label would land on one already drawn.
  const labelCities = []
  ;[...used].filter(c => project(c)).sort((a, b) => (c => c === SHOP_CITY ? -1 : 0)(a) - (c => c === SHOP_CITY ? -1 : 0)(b) || project(a)[1] - project(b)[1]).forEach(c => {
    const [x, y] = project(c)
    if (!labelCities.some(o => { const [ox, oy] = project(o); return Math.abs(oy - y) < 11 && Math.abs(ox - x) < 70 })) labelCities.push(c)
  })
  const served = replay ? progressAt(replay.timeline, replay.clock) : null
  const pinJob = pinJobId ? jobById(scenario, pinJobId) : null
  const routes = teams.filter(t => t.stops.length).map(t => {
    const color = teamColor(scenario, t.teamId), shape = teamShape(scenario, t.teamId)
    let n = 0
    const nodes = t.stops.map(s => ({ s, p: pos(s.city), n: s.kind === 'job' ? ++n : null }))
    const lockedJobs = frozen?.locked?.[t.teamId] ?? (frozen ? 0 : Infinity)
    // index in nodes of the last locked job: legs up to it are solid
    let lastSolid = -1, seenJobs = 0
    nodes.forEach((nd, i) => { if (nd.s.kind === 'job' && ++seenJobs <= lockedJobs) lastSolid = i })
    const dumpOnly = nodes.length && lastSolid === -1 && frozen ? -1 : lastSolid
    return { t, color, shape, nodes, solidTo: frozen ? dumpOnly : nodes.length }
  })
  const summary = routes.map(r => `${r.t.name}: ${r.nodes.map(n => (n.s.kind === 'dump' ? dumpLabel(n.s) : n.s.city)).join(', then ')}`)
  const dumps = DUMP_SITES.filter(d => teams.some(t => t.stops.some(s => s.kind === 'dump' && s.siteId === d.id)))
  return (
    <figure className={`gx-map gx-map--${size}`}>
      <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} role="img" aria-label={title} preserveAspectRatio="xMidYMid meet">
        <rect className="gx-map-bg" x="0" y="0" width={MAP_W} height={MAP_H} rx="14" />
        <path className="gx-map-lake" d={lakePath()} />
        <path className="gx-map-lake" d={MAP_LAYERS.utahLake} />
        {roads && ROADS.map(r => <path key={r.id} className={'gx-map-road' + (r.minor ? ' gx-map-road--minor' : '')} d={r.d} />)}
        {roads && ROADS.filter(r => !r.minor).map(r => <text key={r.id + 't'} className="gx-map-road-t" x={r.label_at[0]} y={r.label_at[1]}>{r.label}</text>)}
        {Object.keys(CITY_COORDS).map(c => { const [x, y] = project(c); return <circle key={c} className="gx-map-city" cx={x} cy={y} r="2.5" /> })}
        {labelCities.map(c => {
          const [x, y] = project(c)
          const east = x < MAP_W * 0.62
          return <text key={c} className="gx-map-label" x={east ? x + 11 : x - 11} y={y - 9} textAnchor={east ? 'start' : 'end'}>{c}</text>
        })}
        {routes.map(r => {
          const faded = activeTeam && activeTeam !== r.t.teamId
          // a mid-job dump is a round trip: out to the dump and back to the job's city
          const pts = [{ p: shop, idx: -1 }]
          r.nodes.forEach((n, k) => { pts.push({ p: n.p, idx: k }); if (n.s.midJob && k > 0) pts.push({ p: r.nodes[k - 1].p, idx: k }) })
          pts.push({ p: shop, idx: r.nodes.length })
          const legs = pts.slice(1).map((q, i) => ({ a: pts[i].p, b: q.p, solid: q.idx <= r.solidTo }))
          return (
            <g key={r.t.teamId} className={'gx-route' + (faded ? ' gx-route--dim' : '') + (activeTeam === r.t.teamId ? ' gx-route--on' : '')} stroke={r.color}>
              {legs.map((l, i) => <line key={i} x1={l.a[0]} y1={l.a[1]} x2={l.b[0]} y2={l.b[1]} strokeDasharray={l.solid ? undefined : '5 5'} />)}
              {legs.map((l, i) => { const a = arrowAt(l.a, l.b); return a && <polygon key={'a' + i} className="gx-map-arrow" fill={r.color} stroke="none" points={a.map(q => q.join(',')).join(' ')} /> })}
            </g>
          )
        })}
        {unassignedJobs.map(j => {
          const [x, y] = pos(j.city)
          return (
            <g key={j.id} className={onPickJob ? 'gx-map-hit' : undefined} {...(onPickJob ? { role: 'button', tabIndex: 0, 'aria-label': `${j.city} job, not assigned. Select`, onClick: () => onPickJob(j.id), onKeyDown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPickJob(j.id) } } } : {})}>
              <circle className={'gx-map-un' + (j.id === selectedJobId ? ' gx-map-un--sel' : '')} cx={x} cy={y} r="5.5" />
              {onPickJob && <circle className="gx-map-tap" cx={x} cy={y} r="15" />}
            </g>
          )
        })}
        {dumps.map(d => { const [x, y] = project(d.city); return <polygon key={d.id} className="gx-map-dump" points={`${x},${y - 8} ${x + 8},${y} ${x},${y + 8} ${x - 8},${y}`} /> })}
        <rect className="gx-map-shop" x={shop[0] - 7} y={shop[1] - 7} width="14" height="14" rx="3" />
        <text className="gx-map-shop-t" x={shop[0]} y={shop[1] + 0.5}>S</text>
        {routes.map(r => {
          const dim = activeTeam && activeTeam !== r.t.teamId
          return r.nodes.map((nd, i) => nd.s.kind === 'job' && (
            <g key={r.t.teamId + i} className={onPickJob ? 'gx-map-hit' : undefined}
              {...(onPickJob ? { role: 'button', tabIndex: 0, 'aria-label': `Stop ${nd.n}, ${nd.s.city}. Select`, onClick: () => onPickJob(nd.s.jobId), onKeyDown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPickJob(nd.s.jobId) } } } : {})}>
              <Marker shape={r.shape} x={nd.p[0]} y={nd.p[1]} fill={r.color} dim={dim || (served && !served.done.has(nd.s.jobId) && !served.now.has(nd.s.jobId))} sel={nd.s.jobId === selectedJobId}>{nd.n}</Marker>
              {onPickJob && <circle className="gx-map-tap" cx={nd.p[0]} cy={nd.p[1]} r="15" />}
            </g>
          ))
        })}
        {replay && replay.timeline.rows.filter(row => row.blocks.length).map(row => {
          const p = truckAt(row, scenario, replay.clock)
          return <g key={'tk' + row.teamId} className="gx-truck" transform={`translate(${p.x},${p.y})`}><circle r="9" fill="none" stroke={teamColor(scenario, row.teamId)} strokeWidth="3" /><circle r="3.5" fill={teamColor(scenario, row.teamId)} /></g>
        })}
        {pinJob && project(pinJob.city) && (() => {
          const [x, y] = project(pinJob.city)
          return (
            <g className="gx-pin" transform={`translate(${x},${y})`}>
              <circle className="gx-pin-pulse" r="12" />
              <circle className="gx-pin-dot" r="7" />
              <text className="gx-pin-t" y="-17">NEW</text>
            </g>
          )
        })()}
      </svg>
      <figcaption className="gx-map-legend" aria-hidden="true">
        {routes.map(r => <span key={r.t.teamId}><i style={{ background: r.color }} />{teamCode({ id: r.t.teamId })}</span>)}
        <span><i className="gx-lg-shop" />Shop</span>
        {dumps.length > 0 && <span><i className="gx-lg-dump" />Dump</span>}
      </figcaption>
      <button type="button" className="gx-btn gx-btn--ghost gx-roadbtn" aria-pressed={roads} onClick={() => setRoads(r => !r)}>{roads ? 'Hide highways' : 'Show highways'}</button>
      <ul className="gx-sr">{summary.map(s => <li key={s}>{s}</li>)}</ul>
    </figure>
  )
}
