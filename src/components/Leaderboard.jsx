import React, { Fragment, useEffect, useMemo, useState } from 'react'
import { fetchLatestLeaderboard, fetchRouteDays, fetchRouteFreshness, fetchSnapshotHistory } from '../leaderboardData'
import { monthLabel } from '../lbLogic'
import { prepareHistory, trendFor, pointsFor } from '../leaderboardTrends'
import { LbSyncBadge, TrendBadge, Spark } from './LbParts'
import LbMyDay from './LbMyDay'
import LbYesterday from './LbYesterday'
import { leaderRow, RES_AJS_STANDARD, jobsToStandard, perJob, routePriceIndex, pricesForRow, daysInPeriod, priceDistribution, discountSummary, mergeLeaderEntries, PRICE_BANDS, ROLE_GROUPS } from '../hqLogic'
import './Leaderboard.css'

const fmtPct = v => (v == null ? '—' : `${Math.round(v * 100)}%`)
const fmtMoney = v => (v == null ? '—' : `$${Math.round(v).toLocaleString()}`)

const COLUMNS = [
  { key: 'rank', label: 'Rank', num: true, asc: true },
  { key: 'name', label: 'Name' },
  { key: 'jobs', label: 'Jobs', num: true },
  { key: 'revenue', label: 'Revenue', num: true },
  { key: 'resAjs', label: 'Res AJS', num: true },
  { key: 'truckPlus', label: 'Truck+', num: true },
  { key: 'oneSixth', label: '1/6 or less', num: true },
  { key: 'reviews', label: 'Reviews', num: true },
  { key: 'nps', label: 'NPS', num: true },
  { key: 'cancels', label: 'Cancels', num: true, asc: true },
]

export default function Leaderboard() {
  const [period, setPeriod] = useState('this_month')
  const [state, setState] = useState({ loading: true })
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('all')
  const [sort, setSort] = useState({ key: 'rank', dir: 1 })
  const [openKey, setOpenKey] = useState(null)
  const [routes, setRoutes] = useState(null) // { days, index, missingTable } once loaded

  const [history, setHistory] = useState(null) // prepared daily snapshots of this month (trends)
  const [routesAt, setRoutesAt] = useState(null)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    if (period === 'yesterday') return undefined
    let alive = true
    setState({ loading: true })
    setRoutes(null)
    setHistory(null)
    setOpenKey(null)
    fetchLatestLeaderboard(period, { carryOver: true }).then(async r => {
      if (!alive) return
      setState({ loading: false, ...r })
      const date = r.snapshot?.period_date
      if (!date) return
      const rd = await fetchRouteDays(date)
      if (alive) setRoutes({ ...rd, index: routePriceIndex(daysInPeriod(rd.days, date)) })
      fetchRouteFreshness().then(f => { if (alive) setRoutesAt(f.capturedAt) })
      // Trends only make sense for a month in progress: one snapshot per day of this_month.
      if (r.snapshot.period === 'this_month') {
        const h = await fetchSnapshotHistory(date)
        if (alive) setHistory(prepareHistory(h.history))
      }
    })
    return () => { alive = false }
  }, [period, reload])
  useEffect(() => { setOpenKey(null) }, [role])

  // One row per person: ops' duplicate rows ("Silva1" + "Silva2") are combined.
  const rows = useMemo(() => mergeLeaderEntries(state.snapshot?.entries || []).map(leaderRow), [state.snapshot])
  const hasRevenue = useMemo(() => rows.some(r => r.revenue), [rows])
  const cols = useMemo(() => COLUMNS.filter(c => c.key !== 'revenue' || hasRevenue), [hasRevenue])

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows
      .filter(r => role === 'all' || r.role === role)
      .filter(r => !q || r.name.toLowerCase().includes(q))
      .sort((a, b) => {
        const av = a[sort.key], bv = b[sort.key]
        if (sort.key === 'name') return a.name.localeCompare(b.name) * sort.dir
        if (av == null && bv == null) return 0
        if (av == null) return 1 // blanks last either way
        if (bv == null) return -1
        return (av - bv) * sort.dir
      })
  }, [rows, search, role, sort])

  function clickSort(col) {
    setSort(s => (s.key === col.key ? { key: col.key, dir: -s.dir } : { key: col.key, dir: col.asc ? 1 : -1 }))
  }

  const ranked = [...rows].filter(r => r.rank != null).sort((a, b) => a.rank - b.rank || b.resJobs - a.resJobs)
  const podium = ranked.slice(0, 3)
  const tiedOff = ranked.filter(r => r.rank <= 3).length - podium.length // people tied into the top 3 who don't fit on the podium
  const trendOf = useMemo(() => {
    const cache = new Map()
    return r => { if (!history?.length) return null; if (!cache.has(r.key)) cache.set(r.key, trendFor(history, r)); return cache.get(r.key) }
  }, [history])
  const pointsOf = r => (history?.length ? pointsFor(history, r) : [])
  const monthName = monthLabel(state.snapshot?.period_date)
  const team = useMemo(() => {
    const withRes = rows.filter(r => r.resJobs > 0)
    return {
      jobs: rows.reduce((s, r) => s + r.jobs, 0),
      above: withRes.filter(r => r.aboveStandard).length,
      withRes: withRes.length,
      reviews: rows.reduce((s, r) => s + r.reviews, 0),
      revenue: rows.some(r => r.revenue != null) ? rows.reduce((s, r) => s + (r.revenue || 0), 0) : null,
    }
  }, [rows])

  return (
    <div className="lb">
      <div className="page-head">
        <div>
          <h2 className="page-title">Leaderboard</h2>
          <p className="page-sub">From ops.1800gotjunk.com</p>
        </div>
        <div className="view-toggle seg lb-seg" role="group" aria-label="Period">
          <button className={`toggle-btn ${period === 'this_month' ? 'active' : ''}`} aria-pressed={period === 'this_month'} onClick={() => setPeriod('this_month')}>This month</button>
          <button className={`toggle-btn ${period === 'last_month' ? 'active' : ''}`} aria-pressed={period === 'last_month'} onClick={() => setPeriod('last_month')}>Last month</button>
          <button className={`toggle-btn ${period === 'yesterday' ? 'active' : ''}`} aria-pressed={period === 'yesterday'} onClick={() => setPeriod('yesterday')}>Yesterday</button>
        </div>
      </div>
      {period === 'yesterday' ? <LbYesterday /> : state.loading ? (
        <div className="hq-loading"><div className="loading-spinner" /><p>Loading leaderboard...</p></div>
      ) : state.missingTable ? (
        <div className="hq-empty">
          <strong>Leaderboard isn't set up yet.</strong>
          <span>Run supabase/leaderboard_tables.sql in the Supabase SQL editor, then install the Team Manager Sync extension.</span>
        </div>
      ) : state.error ? (
        <div className="hq-empty">Couldn't load the leaderboard: {state.error.message}</div>
      ) : !state.snapshot ? (
        <div className="hq-empty">
          <strong>No stats synced yet.</strong>
          <span>They appear after a manager with the Team Manager Sync extension opens ops.1800gotjunk.com.</span>
        </div>
      ) : rows.length === 0 ? (
        <div className="hq-empty">No jobs on the leaderboard for this period yet.</div>
      ) : (
        <>
          <LbSyncBadge capturedAt={state.snapshot.captured_at} routesAt={routesAt} onRefresh={() => setReload(n => n + 1)} />
          {state.carriedOver && <p className="lb-note">No jobs this month yet. Showing {monthName}'s final board until the first job is in.</p>}
          {state.fallback && <p className="lb-note">Last month's board hasn't synced. Showing the board for {monthName}.</p>}
          <LbMyDay rows={rows} trendOf={trendOf} trendPoints={pointsOf} />
          <div className="lb-podium">
            {podium.map((r, i) => (
              <div key={r.key} className={`lb-podium-card place-${i + 1}`}>
                <span className="lb-place"><span className="lb-medal" aria-hidden="true">{i + 1}</span><span className="lb-place-txt">#{r.rank}</span></span>
                <span className="lb-podium-name">{r.name}</span>
                <span className="lb-podium-stat">{fmtMoney(r.resAjs)} <small>res AJS</small></span>
                <span className="lb-podium-sub">{r.jobs} jobs · {r.reviews} reviews{r.resJobs < 5 && <span className="lb-few"> · few res jobs</span>}</span>
                <TrendBadge trend={trendOf(r)} />
              </div>
            ))}
            <div className="lb-podium-card team">
              <span className="lb-place"><span className="lb-place-txt">Team</span></span>
              <span className="lb-podium-name">{team.jobs} jobs{team.revenue != null ? ` · ${fmtMoney(team.revenue)}` : ''}</span>
              <span className="lb-podium-stat">{team.above}/{team.withRes} <small>above ${RES_AJS_STANDARD}</small></span>
              {team.withRes > 0 && <span className="lb-meter" aria-hidden="true"><i style={{ width: `${(team.above / team.withRes) * 100}%` }} /></span>}
              <span className="lb-podium-sub">{team.reviews} Google reviews</span>
            </div>
          </div>

          {tiedOff > 0 && <p className="lb-detail-note">{tiedOff} more tied for the top 3. See the list below.</p>}
          <div className="lb-filters" role="tablist" aria-label="Filter by rank">
            {[{ key: 'all', label: 'All' }, ...ROLE_GROUPS].map(g => {
              const n = g.key === 'all' ? rows.length : rows.filter(r => r.role === g.key).length
              if (g.key !== 'all' && n === 0) return null
              return (
                <button key={g.key} role="tab" aria-selected={role === g.key} className={`lb-filter ${role === g.key ? 'active' : ''}`} onClick={() => setRole(g.key)}>
                  {g.label}<span className="lb-filter-n">{n}</span>
                </button>
              )
            })}
          </div>
          <div className="hq-toolbar">
            <input className="hq-search lb-search" type="search" aria-label="Find yourself" placeholder="Find yourself..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>

          {/* Phones: one card per person instead of the wide table. */}
          <div className="lb-cards">
            <label className="lb-sort"><span>Sort by</span>
              <select value={`${sort.key}:${sort.dir}`} onChange={e => { const [key, dir] = e.target.value.split(':'); setSort({ key, dir: Number(dir) }) }}>
                <option value="rank:1">Rank</option>
                <option value="resAjs:-1">Res AJS (high first)</option>
                <option value="resAjs:1">Res AJS (low first)</option>
                <option value="revenue:-1">Revenue</option>
                <option value="jobs:-1">Jobs</option>
                <option value="reviews:-1">Reviews</option>
                <option value="truckPlus:-1">Truck+</option>
                <option value="oneSixth:1">1/6 or less (lowest first)</option>
                <option value="nps:-1">NPS</option>
                <option value="cancels:1">Cancels (fewest first)</option>
                <option value="name:1">Name</option>
              </select>
            </label>
            {shown.map(r => {
              const open = openKey === r.key
              return (
                <div key={r.key} className={`lb-card ${open ? 'open' : ''} ${r.rank != null && r.rank <= 3 ? `top top-${r.rank}` : ''}`}>
                  <button className="lb-card-top" onClick={() => setOpenKey(open ? null : r.key)} aria-expanded={open}>
                    <span className="lb-card-rank"><small>Rank</small><b>{r.rank ?? '—'}</b></span>
                    <span className="lb-card-who">
                      <b>{r.name}</b>
                      <small>{r.jobs} jobs · {r.resJobs} res · {r.comJobs} com{r.revenue != null ? ` · ${fmtMoney(r.revenue)}` : ''}</small>
                    </span>
                    <span className="lb-card-ajs">
                      <span className={`lb-ajs ${ajsClass(r)}`}>{fmtMoney(r.resAjs)}</span>
                      <small>res AJS</small>
                      <TrendBadge trend={trendOf(r)} />
                    </span>
                    <span className={`lb-caret ${open ? 'open' : ''}`} aria-hidden="true">›</span>
                  </button>
                  <AjsMeter r={r} />
                  <ToStandard r={r} />
                  <dl className="lb-card-stats">
                    <div><dt>Truck+</dt><dd>{fmtPct(r.truckPlus)}</dd></div>
                    <div><dt>1/6 or less</dt><dd>{fmtPct(r.oneSixth)}</dd></div>
                    <div><dt>Reviews</dt><dd>{r.reviews}</dd></div>
                    <div><dt>NPS</dt><dd>{r.nps == null ? '—' : Math.round(r.nps * 100)}</dd></div>
                  </dl>
                  {open && <Breakdown r={r} total={rows.length} routes={routes} points={pointsOf(r)} />}
                </div>
              )
            })}
          </div>
          <div className="lb-table-wrap">
            <table className="lb-table">
              <thead>
                <tr>
                  {cols.map(c => (
                    <th key={c.key} className={c.num ? 'num' : ''} aria-sort={sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                      <button onClick={() => clickSort(c)} className={sort.key === c.key ? 'sorted' : ''}>
                        {c.label}{sort.key === c.key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map(r => {
                  const open = openKey === r.key
                  return (
                  <Fragment key={r.key}>
                  <tr className={`lb-row ${open ? 'open' : ''} ${r.rank != null && r.rank <= 3 ? `top top-${r.rank}` : ''}`} onClick={() => setOpenKey(open ? null : r.key)}
                    tabIndex={0} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenKey(open ? null : r.key) } }}
                    aria-expanded={open}>
                    <td className="num lb-rank"><span className="lb-rank-badge">{r.rank ?? '—'}</span></td>
                    <td>
                      <span className="lb-name"><span className={`lb-caret ${open ? 'open' : ''}`}>›</span>{r.name}</span>
                      {r.title && <span className="lb-title">{r.title}</span>}
                    </td>
                    <td className="num">{r.jobs}<span className="lb-split">{r.resJobs} res · {r.comJobs} com</span></td>
                    {hasRevenue && <td className="num lb-rev">{fmtMoney(r.revenue)}</td>}
                    <td className="num">
                      <span className={`lb-ajs ${ajsClass(r)}`}>{fmtMoney(r.resAjs)}</span>
                      <TrendBadge trend={trendOf(r)} />
                      <AjsMeter r={r} />
                      <ToStandard r={r} />
                    </td>
                    <td className="num">{fmtPct(r.truckPlus)}</td>
                    <td className="num">{fmtPct(r.oneSixth)}</td>
                    <td className="num">{r.reviews}</td>
                    <td className="num">{r.nps == null ? '—' : Math.round(r.nps * 100)}</td>
                    <td className="num">{r.cancels}</td>
                  </tr>
                  {open && (
                    <tr className="lb-detail-row">
                      <td colSpan={cols.length}><Breakdown r={r} total={rows.length} routes={routes} points={pointsOf(r)} /></td>
                    </tr>
                  )}
                  </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="lb-foot">
            Click a name for their residential and commercial split. Res AJS is compared to the ${RES_AJS_STANDARD} standard. NPS is out of 100.
            {rows.length > 0 && rows.every(r => r.revenue == null) && ' Revenue appears after the next sync from ops (Team Manager Sync 1.2).'}
          </p>
        </>
      )}
    </div>
  )
}

const pctTxt = v => (v == null ? '—' : `${Math.round(v * 100)}%`)
const rankTxt = (rank, total) => (rank ? `#${rank} of ${total}` : '')

// Expanded view for one person: residential vs commercial, then every stat with its rank.
function Breakdown({ r, total, routes, points }) {
  const hasRev = r.revenue != null
  const resShare = hasRev && r.revenue > 0 ? (r.resRevenue || 0) / r.revenue : null
  const stats = [
    { label: 'Truck+', value: pctTxt(r.truckPlus), sub: `${r.truckPlusCount} jobs`, rank: r.ranks.truckPlus },
    { label: '1/6 or less', value: pctTxt(r.oneSixth), sub: `${r.oneSixthCount} jobs`, rank: r.ranks.oneSixthOrLess },
    { label: 'Google reviews', value: String(r.reviews), sub: `${pctTxt(r.reviewRate)} of jobs`, rank: r.ranks.googleReviews },
    { label: 'NPS', value: r.nps == null ? '—' : String(Math.round(r.nps * 100)), sub: r.npsResponses ? `${r.npsResponses} responses${r.npsPromoters != null ? ` · ${r.npsPromoters} promoters, ${r.npsDetractors ?? 0} detractors` : ''}` : 'no responses', rank: r.ranks.nps },
    { label: 'NPS return rate', value: pctTxt(r.npsReturnRate), sub: 'surveys returned', rank: r.ranks.npsReturnRate },
    { label: 'Onsite cancels', value: String(r.cancels), sub: `${pctTxt(r.cancelRate)} of jobs`, rank: r.ranks.onsiteCancellations },
  ]
  return (
    <div className="lb-detail">
      <div className="lb-split-cards">
        <div className="lb-split-card res">
          <span className="lb-split-label">Residential</span>
          <span className="lb-split-big">{hasRev ? fmtMoney(r.resRevenue) : '—'}</span>
          <span className="lb-split-sub">{r.resJobs} jobs · avg {fmtMoney(r.resAjs)}{r.resJobs > 0 && r.resAjs != null ? (r.aboveStandard ? ` (above $${RES_AJS_STANDARD})` : ` (under $${RES_AJS_STANDARD})`) : ''}</span>
          {r.ranks.resAjs ? <span className="lb-split-rank">Res AJS {rankTxt(r.ranks.resAjs, total)}</span> : null}
        </div>
        <div className="lb-split-card com">
          <span className="lb-split-label">Commercial</span>
          <span className="lb-split-big">{hasRev ? fmtMoney(r.comRevenue) : '—'}</span>
          <span className="lb-split-sub">{r.comJobs} jobs · avg {fmtMoney(perJob(r.comRevenue, r.comJobs))}</span>
        </div>
        <div className="lb-split-card total">
          <span className="lb-split-label">Total</span>
          <span className="lb-split-big">{hasRev ? fmtMoney(r.revenue) : '—'}</span>
          <span className="lb-split-sub">{r.jobs} jobs · avg {fmtMoney(perJob(r.revenue, r.jobs))}</span>
          {resShare != null && (
            <span className="lb-share" title={`${Math.round(resShare * 100)}% residential, ${100 - Math.round(resShare * 100)}% commercial`}>
              <i style={{ width: `${resShare * 100}%` }} />
            </span>
          )}
          {resShare != null && <span className="lb-share-key">{Math.round(resShare * 100)}% res · {100 - Math.round(resShare * 100)}% com</span>}
        </div>
      </div>
      {!hasRev && <p className="lb-detail-note">Revenue shows after the next sync from ops.</p>}
      {points?.length > 1 && <div className="lb-detail-note"><Spark points={points} /> Res AJS each day this month (dashed line is ${RES_AJS_STANDARD})</div>}
      <PriceChart r={r} routes={routes} />
      <div className="lb-stat-grid">
        {stats.map(s => (
          <div key={s.label} className="lb-stat">
            <span className="lb-stat-label">{s.label}</span>
            <span className="lb-stat-value">{s.value}</span>
            <span className="lb-stat-sub">{s.sub}</span>
            {s.rank ? <span className="lb-stat-rank">{rankTxt(s.rank, total)}</span> : null}
          </div>
        ))}
      </div>
    </div>
  )
}

// Residential clipboard prices (before discounts) by price point. A job counts in the
// highest price point at or below it: $728 -> 7/8.
function PriceChart({ r, routes }) {
  if (!routes) return null
  const head = <div className="lb-pp-head"><span className="lb-pp-title">Residential price points</span></div>
  if (routes.missingTable || routes.days.length === 0) {
    return (
      <div className="lb-pp">{head}
        <p className="lb-detail-note">{routes.error && !routes.missingTable ? `Couldn't load job prices (${routes.error.message}). Try Refresh.` : <>Job prices show after the next sync from ops (Team Manager Sync 1.3{routes.missingTable ? ' and supabase/route_days.sql' : ''}).</>}</p>
      </div>
    )
  }
  const jobs = pricesForRow(routes.index, r)
  const prices = jobs.map(j => j.crewPrice) // price after the crew's own (negotiated) discounts; promos don't count against them
  const disc = discountSummary(jobs)
  if (prices.length === 0) {
    return <div className="lb-pp">{head}<p className="lb-detail-note">No completed residential jobs found on routes for this period.</p></div>
  }
  const dist = priceDistribution(prices)
  const max = Math.max(...dist.map(b => b.count))
  const top = dist.reduce((a, b) => (b.count > a.count ? b : a))
  const atHalf = prices.filter(p => p >= 498).length
  return (
    <div className="lb-pp">
      <div className="lb-pp-head">
        <span className="lb-pp-title">Residential price points</span>
        <span className="lb-pp-sub">
          {prices.length} completed jobs · most at {top.label} ({top.price}) · {Math.round((atHalf / prices.length) * 100)}% at 1/2 or more
        </span>
      </div>
      <div className="lb-pp-chart" role="img" aria-label={dist.map(b => `${b.price}: ${b.count}`).join(', ')}>
        {dist.map(b => (
          <div key={b.label} className={`lb-pp-col ${b.count === 0 ? 'zero' : ''}`}
            title={`${b.price} (${b.label}): ${b.count} job${b.count === 1 ? '' : 's'}${PRICE_BANDS.filter(x => b.bands[x.key]).length > 1 ? ` (${PRICE_BANDS.filter(x => b.bands[x.key]).map(x => `${b.bands[x.key]} ${x.label}`).join(', ')})` : ''}`}>
            <span className="lb-pp-count">{b.count || ''}</span>
            <span className="lb-pp-bar">
              <span className="lb-pp-stack" style={{ height: `${max ? (b.count / max) * 100 : 0}%` }}>
                {PRICE_BANDS.filter(x => b.bands[x.key]).map(x => <i key={x.key} className={`pb-${x.key}`} style={{ flexGrow: b.bands[x.key] }} />)}
              </span>
            </span>
            <span className="lb-pp-label">{b.label}</span>
            <span className="lb-pp-price">{b.min === 0 ? '<$158' : b.price}</span>
          </div>
        ))}
      </div>
      {disc.known ? (
        <div className="lb-pp-discs">
          {disc.crew.count > 0 ? (
            <p className="lb-pp-disc">
              <b>Crew discounts: {disc.crew.count} of {jobs.length} jobs · {fmtMoney(disc.crew.total)} off</b>
              <span>Biggest: {disc.crew.biggest.map(j => `${fmtMoney(j.list)} → ${fmtMoney(j.crewPrice)}`).join(', ')}</span>
            </p>
          ) : <p className="lb-pp-disc none">No crew discounts this period.</p>}
          {disc.promo.count > 0 && (
            <p className="lb-pp-disc none">
              <b>Promos & coupons: {disc.promo.count} jobs · {fmtMoney(disc.promo.total)} off</b>
              <span>Not counted against the crew.</span>
            </p>
          )}
        </div>
      ) : (
        <p className="lb-detail-note">Discounts show after the next sync from ops (Team Manager Sync 1.4). Until then the bars use the clipboard price.</p>
      )}
      <div className="lb-pp-key">
        {PRICE_BANDS.map(x => <span key={x.key}><i className={`pb-${x.key}`} />{x.label}</span>)}
      </div>
      <p className="lb-pp-note">{disc.known ? 'Price after crew discounts (promos and coupons are left out).' : 'Clipboard price before discounts.'} Each job counts in the price point at or below it ($728 counts as 7/8). $748 to $823 is Full, $824 and up is TP (Truck Plus).</p>
    </div>
  )
}

const ajsClass = r => (r.resJobs === 0 || r.resAjs == null ? '' : r.aboveStandard ? 'ok' : 'bad')

// Progress toward the res AJS standard. The words carry the meaning; color is a bonus.
function AjsMeter({ r }) {
  if (r.resJobs === 0 || r.resAjs == null) return null
  const pct = Math.max(0, Math.min(1, r.resAjs / RES_AJS_STANDARD))
  return (
    <span className={`lb-ajs-meter ${r.aboveStandard ? 'ok' : 'bad'}`}>
      <span className="lb-meter" aria-hidden="true"><i style={{ width: `${pct * 100}%` }} /></span>
      <span className="lb-ajs-flag">{r.aboveStandard ? `✓ Above $${RES_AJS_STANDARD}` : `▼ Under $${RES_AJS_STANDARD}`}</span>
    </span>
  )
}

// Two ways to reach the res AJS standard: one big job, or 5 solid ones.
function ToStandard({ r }) {
  const one = jobsToStandard(r, 1), five = jobsToStandard(r, 5)
  if (!one) return null
  return (
    <span className="lb-target" title={`To reach $${RES_AJS_STANDARD} res AJS`}>
      <span>1 job: <b>${one.each.toLocaleString()}</b></span>
      <span>5 jobs: <b>${five.each.toLocaleString()}</b> each</span>
    </span>
  )
}
