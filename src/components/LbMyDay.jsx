import React, { useState } from 'react'
import { RES_AJS_STANDARD } from '../hqLogic'
import { coachLine, matchMe, teamAjs } from '../lbLogic'
import { TrendBadge, Spark } from './LbParts'
import './LbExtras.css'
const KEY = 'lb_me', KEY_NAME = 'lb_me_name' // not the Gauntlet's gx_player: different identity
const money = v => (v == null ? '—' : `$${Math.round(v).toLocaleString()}`)
const pct = v => (v == null ? '—' : `${Math.round(v * 100)}%`)
const read = k => { try { return localStorage.getItem(k) || '' } catch { return '' } }
const write = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k) } catch { /* private mode: identity just isn't remembered */ } }
// Personal card above the podium. First visit: pick your name once.
export default function LbMyDay({ rows, trendOf, trendPoints }) {
  const [meId, setMeId] = useState(() => read(KEY))
  const [meName, setMeName] = useState(() => read(KEY_NAME))
  const people = [...rows].sort((a, b) => a.name.localeCompare(b.name))
  const me = matchMe(rows, meId, meName)
  function choose(key) {
    const r = rows.find(x => x.key === key)
    setMeId(r?.key || ''); setMeName(r?.name || '')
    write(KEY, r?.key || ''); write(KEY_NAME, r?.name || '')
  }
  if (!meId && !meName) {
    return (
      <label className="lb-me-pick">Who are you?
        <select value="" onChange={e => choose(e.target.value)} aria-label="Pick your name">
          <option value="">Pick your name…</option>
          {people.map(r => <option key={r.key} value={r.key}>{r.name}</option>)}
        </select>
      </label>
    )
  }
  const trend = me ? trendOf(me) : null
  const team = teamAjs(rows)
  return (
    <section className="lb-me" aria-label="My day">
      {me ? (
        <>
          <div className="lb-me-top">
            <span className="lb-me-name">{me.name}</span>
            <span className="lb-me-rank">{me.rank ? `#${me.rank} of ${rows.length}` : ''} <TrendBadge trend={trend} /></span>
          </div>
          <div className={`lb-me-ajs ${me.resJobs && me.resAjs != null ? (me.aboveStandard ? 'ok' : 'bad') : ''}`}>{me.resJobs ? money(me.resAjs) : '—'} <small style={{ fontSize: 13, fontWeight: 600 }}>res AJS (goal ${RES_AJS_STANDARD})</small></div>
          <p className="lb-me-line">{coachLine(me, trend)}</p>
          {team.ajs != null && <small style={{ color: 'var(--gray-500)' }}>Team res AJS: {money(team.ajs)}</small>}
          <Spark points={trendPoints(me)} />
          <dl className="lb-me-stats">
            <div><dt>Truck+</dt><dd>{pct(me.truckPlus)}</dd></div>
            <div><dt>1/6 or less</dt><dd>{pct(me.oneSixth)}</dd></div>
            <div><dt>Reviews</dt><dd>{me.reviews}</dd></div>
            <div><dt>NPS</dt><dd>{me.nps == null ? '—' : Math.round(me.nps * 100)}</dd></div>
          </dl>
        </>
      ) : (
        <p className="lb-me-line">No stats for you yet this period{meName ? `, ${meName}` : ''}.</p>
      )}
      <button type="button" className="lb-link" onClick={() => choose('')}>Not you?</button>
    </section>
  )
}
