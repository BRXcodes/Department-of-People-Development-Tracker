import React, { useEffect, useMemo, useState } from 'react'
import { fetchLatestLeaderboard, syncedAgo } from '../leaderboardData'
import { leaderRow, RES_AJS_STANDARD, ajsGapText } from '../hqLogic'
import './Leaderboard.css'

const fmtPct = v => (v == null ? '—' : `${Math.round(v * 100)}%`)
const fmtMoney = v => (v == null ? '—' : `$${Math.round(v).toLocaleString()}`)

const COLUMNS = [
  { key: 'rank', label: 'Rank', num: true, asc: true },
  { key: 'name', label: 'Name' },
  { key: 'jobs', label: 'Jobs', num: true },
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
  const [sort, setSort] = useState({ key: 'rank', dir: 1 })

  useEffect(() => {
    let alive = true
    setState({ loading: true })
    fetchLatestLeaderboard(period).then(r => { if (alive) setState({ loading: false, ...r }) })
    return () => { alive = false }
  }, [period])

  const rows = useMemo(() => (state.snapshot?.entries || []).map(leaderRow), [state.snapshot])

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows
      .filter(r => !q || r.name.toLowerCase().includes(q))
      .sort((a, b) => {
        const av = a[sort.key], bv = b[sort.key]
        if (sort.key === 'name') return a.name.localeCompare(b.name) * sort.dir
        if (av == null && bv == null) return 0
        if (av == null) return 1 // blanks last either way
        if (bv == null) return -1
        return (av - bv) * sort.dir
      })
  }, [rows, search, sort])

  function clickSort(col) {
    setSort(s => (s.key === col.key ? { key: col.key, dir: -s.dir } : { key: col.key, dir: col.asc ? 1 : -1 }))
  }

  const podium = [...rows].filter(r => r.rank != null).sort((a, b) => a.rank - b.rank).slice(0, 3)
  const stale = state.snapshot && Date.now() - Date.parse(state.snapshot.captured_at) > 26 * 3600000
  const team = useMemo(() => {
    const withRes = rows.filter(r => r.resJobs > 0)
    return {
      jobs: rows.reduce((s, r) => s + r.jobs, 0),
      above: withRes.filter(r => r.aboveStandard).length,
      withRes: withRes.length,
      reviews: rows.reduce((s, r) => s + r.reviews, 0),
    }
  }, [rows])

  return (
    <div className="lb">
      <div className="page-head">
        <div>
          <h2 className="page-title">Leaderboard</h2>
          <p className="page-sub">
            {state.snapshot
              ? <>From ops.1800gotjunk.com · synced {syncedAgo(state.snapshot.captured_at)}{stale && <span className="lb-stale"> · may be out of date</span>}</>
              : 'From ops.1800gotjunk.com'}
          </p>
        </div>
        <div className="view-toggle seg lb-seg">
          <button className={`toggle-btn ${period === 'this_month' ? 'active' : ''}`} onClick={() => setPeriod('this_month')}>This month</button>
          <button className={`toggle-btn ${period === 'last_month' ? 'active' : ''}`} onClick={() => setPeriod('last_month')}>Last month</button>
        </div>
      </div>

      {state.loading ? (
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
          <div className="lb-podium">
            {podium.map((r, i) => (
              <div key={r.key} className={`lb-podium-card place-${i + 1}`}>
                <span className="lb-place">#{r.rank}</span>
                <span className="lb-podium-name">{r.name}</span>
                <span className="lb-podium-stat">{fmtMoney(r.resAjs)} <small>res AJS</small></span>
                <span className="lb-podium-sub">{r.jobs} jobs · {r.reviews} reviews</span>
              </div>
            ))}
            <div className="lb-podium-card team">
              <span className="lb-place">Team</span>
              <span className="lb-podium-name">{team.jobs} jobs</span>
              <span className="lb-podium-stat">{team.above}/{team.withRes} <small>above ${RES_AJS_STANDARD}</small></span>
              <span className="lb-podium-sub">{team.reviews} Google reviews</span>
            </div>
          </div>

          <div className="hq-toolbar">
            <input className="hq-search" placeholder="Find yourself..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>

          <div className="lb-table-wrap">
            <table className="lb-table">
              <thead>
                <tr>
                  {COLUMNS.map(c => (
                    <th key={c.key} className={c.num ? 'num' : ''}>
                      <button onClick={() => clickSort(c)} className={sort.key === c.key ? 'sorted' : ''}>
                        {c.label}{sort.key === c.key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map(r => (
                  <tr key={r.key}>
                    <td className="num lb-rank">{r.rank ?? '—'}</td>
                    <td>
                      <span className="lb-name">{r.name}</span>
                      {r.title && <span className="lb-title">{r.title}</span>}
                    </td>
                    <td className="num">{r.jobs}<span className="lb-split">{r.resJobs} res · {r.comJobs} com</span></td>
                    <td className="num">
                      <span className={`lb-ajs ${r.resJobs === 0 ? '' : r.aboveStandard ? 'ok' : 'bad'}`}>{fmtMoney(r.resAjs)}</span>
                      {ajsGapText(r) && <span className="lb-split">{ajsGapText(r)}</span>}
                    </td>
                    <td className="num">{fmtPct(r.truckPlus)}</td>
                    <td className="num">{fmtPct(r.oneSixth)}</td>
                    <td className="num">{r.reviews}</td>
                    <td className="num">{r.nps == null ? '—' : Math.round(r.nps * 100)}</td>
                    <td className="num">{r.cancels}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="lb-foot">
            Res AJS is compared to the ${RES_AJS_STANDARD} standard. NPS is shown out of 100. Dollar revenue isn't synced.
          </p>
        </>
      )}
    </div>
  )
}
