import React from 'react'
import { CITY_COORDS, DUMP_SITES, SHOP_CITY } from '../../gauntlet/index.js'
import { project, projectLatLng, ringOffset, MAP_W, MAP_H } from '../../gauntlet/mapLogic.js'
import { teamColor, teamShape, teamCode, jobById, dumpLabel } from './gxShared.js'

// Rough Wasatch front / Great Salt Lake outline. Decoration only.
const LAKE = [[-112.55, 41.25], [-112.45, 41.05], [-112.3, 40.98], [-112.12, 40.8], [-112.05, 40.78], [-112.0, 40.9], [-112.0, 41.1], [-112.1, 41.3], [-112.5, 41.3]]
const toPath = pts => 'M' + pts.map(p => projectLatLng(p[1], p[0]).join(',')).join('L') + 'Z'

function Marker({ shape, x, y, r = 7.5, fill, children, dim }) {
  let el
  if (shape === 'square') el = <rect x={x - r} y={y - r} width={2 * r} height={2 * r} rx="3" />
  else if (shape === 'triangle') el = <polygon points={`${x},${y - r - 1.5} ${x + r + 1.5},${y + r - 1.5} ${x - r - 1.5},${y + r - 1.5}`} />
  else if (shape === 'hex') el = <polygon points={[0, 1, 2, 3, 4, 5].map(i => `${x + (r + 1) * Math.cos(Math.PI / 3 * i)},${y + (r + 1) * Math.sin(Math.PI / 3 * i)}`).join(' ')} />
  else el = <circle cx={x} cy={y} r={r} />
  return (
    <g className={'gx-mk' + (dim ? ' gx-mk--dim' : '')} fill={fill}>
      {el}
      <text x={x} y={y + 0.5} className="gx-mk-n">{children}</text>
    </g>
  )
}

/**
 * Dependency-free SVG map.
 * Props: scenario, result (evaluate() result), activeTeam (others fade), size 'compact' | 'large',
 *   frozen (curveball stage: driven legs solid, the rest dashed), unassignedJobs (grey dots), pinJobId (curveball job),
 *   selectedJobId (ringed), title (accessible name).
 */
export default function GMap({ scenario, result, activeTeam = null, size = 'compact', frozen = null, unassignedJobs = [], pinJobId = null, selectedJobId = null, title = 'Map of today\'s routes' }) {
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
        <path className="gx-map-lake" d={toPath(LAKE)} />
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
            </g>
          )
        })}
        {unassignedJobs.map(j => {
          const [x, y] = pos(j.city)
          return <circle key={j.id} className={'gx-map-un' + (j.id === selectedJobId ? ' gx-map-un--sel' : '')} cx={x} cy={y} r="5.5" />
        })}
        {dumps.map(d => { const [x, y] = project(d.city); return <polygon key={d.id} className="gx-map-dump" points={`${x},${y - 8} ${x + 8},${y} ${x},${y + 8} ${x - 8},${y}`} /> })}
        <rect className="gx-map-shop" x={shop[0] - 7} y={shop[1] - 7} width="14" height="14" rx="3" />
        <text className="gx-map-shop-t" x={shop[0]} y={shop[1] + 0.5}>S</text>
        {routes.map(r => {
          const dim = activeTeam && activeTeam !== r.t.teamId
          return r.nodes.map((nd, i) => nd.s.kind === 'job' && (
            <Marker key={r.t.teamId + i} shape={r.shape} x={nd.p[0]} y={nd.p[1]} fill={r.color} dim={dim}>{nd.n}</Marker>
          ))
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
      <ul className="gx-sr">{summary.map(s => <li key={s}>{s}</li>)}</ul>
    </figure>
  )
}
