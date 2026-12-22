import React, { useMemo, useState } from 'react'
import { topFocus, belowAjsList } from '../hqPd'
import { teamAjs, teamAjsLine, teamShares, personLever, coachDraft } from '../ajsCoach'
import { allSuggestions, shoutText } from '../hqRecognition'
import { routePriceIndex, pricesForRow, discountSummary, mergeLeaderEntries, leaderRow } from '../hqLogic'

function Fold({ id, title, count, defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="hq-panel hq-fold">
      <button type="button" className="hq-fold-head" aria-expanded={open} aria-controls={id} onClick={() => setOpen(v => !v)}>
        <span className="hq-label">{title}</span>
        {count != null && <span className="hq-count">{count}</span>}
        <span className={`hq-chev ${open ? 'open' : ''}`} aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
        </span>
      </button>
      {open && <div id={id} className="hq-fold-body">{children}</div>}
    </section>
  )
}

// Three manager-only panels: who needs a scenario (People Dev), the AJS coach (one lever per person),
// and wins the data already shows. Rendering is skipped for whatever the data can't support.
export default function HQFocus({ employees, perfById, pdModel, pd, routeDays, onGoTab, onLog, onShout }) {
  const [sent, setSent] = useState({}) // `${empId}|${title}` -> 'saving' | 'done' | 'error'
  const perfRows = useMemo(() => Object.values(perfById), [perfById])
  const focus = useMemo(() => (pdModel ? topFocus(pdModel.focus, 3) : []), [pdModel])
  const index = useMemo(() => (routeDays ? routePriceIndex(routeDays) : null), [routeDays])
  const pricesOf = perf => (index ? pricesForRow(index, perf) : null)

  const team = useMemo(() => teamAjs(perfRows), [perfRows])
  const prevTeam = useMemo(() => {
    const last = (pd?.snapshots || []).filter(s => s.period === 'last_month').sort((a, b) => String(b.period_date).localeCompare(String(a.period_date)))[0]
    return last ? teamAjs(mergeLeaderEntries(last.entries || []).map(leaderRow)) : null
  }, [pd])
  const shares = useMemo(() => teamShares(perfRows), [perfRows])
  const below = useMemo(() => belowAjsList(perfById).below, [perfById])
  const empById = useMemo(() => Object.fromEntries(employees.map(e => [e.id, e])), [employees])
  const coach = useMemo(() => below.map(x => ({ emp: empById[x.id], perf: x.perf, lever: personLever(x.perf, shares, pricesOf(x.perf)) })).filter(x => x.emp && x.lever), [below, empById, shares, index]) // eslint-disable-line react-hooks/exhaustive-deps

  const wins = useMemo(() => allSuggestions(employees, emp => {
    const perf = perfById[emp.id]
    const prices = perf ? pricesOf(perf) : null
    return { perf, person: pdModel?.hist.people[emp.id], months: pdModel?.hist.months || [], discounts: prices && prices.length ? discountSummary(prices) : undefined }
  }), [employees, perfById, pdModel, index]) // eslint-disable-line react-hooks/exhaustive-deps

  async function shout(emp, win) {
    const k = `${emp.id}|${win.title}`
    setSent(s => ({ ...s, [k]: 'saving' }))
    const ok = await onShout(emp, win)
    if (ok) {
      try { await navigator.clipboard?.writeText(shoutText(emp.name, win)) } catch { /* copying is a bonus */ }
    }
    setSent(s => ({ ...s, [k]: ok ? 'done' : 'error' }))
  }

  const showTeam = team.counted > 0
  return (
    <>
      {focus.length > 0 && (
        <Fold id="hq-pd" title="Coaching focus" count={focus.length}>
          <ul className="hq-need-list">
            {focus.map(f => (
              <li key={f.attId} className={`hq-need ${f.red ? 'red' : 'yellow'} ${f.daysSince != null && f.daysSince < 14 ? 'muted' : ''}`}>
                <div className="hq-need-main">
                  <div className="hq-need-body">
                    <strong className="hq-name-plain">{f.name}</strong>
                    <span className="hq-sub">{f.text}</span>
                    {f.daysSince != null && f.daysSince < 14 && <span className="hq-sub">Scenario done {f.daysSince === 0 ? 'today' : `${f.daysSince}d ago`}</span>}
                  </div>
                  {onGoTab && <button type="button" className="hq-btn" onClick={() => onGoTab('pd')}>Plan scenario {f.suggested}</button>}
                </div>
              </li>
            ))}
          </ul>
        </Fold>
      )}
      {showTeam && (
        <Fold id="hq-ajs" title="AJS coach" count={coach.length || null}>
          <p className="hq-ajs-line">{teamAjsLine(team, prevTeam)}</p>
          <p className="hq-sub">{team.above} of {team.counted} people at or above standard</p>
          {!routeDays && <p className="hq-sub">Route prices not loaded yet, so discount and price tips are skipped.</p>}
          {coach.length > 0 && (
            <ul className="hq-need-list">
              {coach.map(({ emp, perf, lever }) => (
                <li key={emp.id} className="hq-need yellow">
                  <div className="hq-need-main">
                    <div className="hq-need-body">
                      <strong className="hq-name-plain">{emp.name} <span className="hq-sub">${Math.round(perf.resAjs)}</span></strong>
                      <span className="hq-sub">{lever.text}</span>
                    </div>
                    <button type="button" className="hq-btn solid" aria-label={`Log 1-on-1 about AJS with ${emp.name}`} onClick={() => onLog(emp, coachDraft(emp.name, lever))}>Log 1-on-1</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Fold>
      )}
      {wins.length > 0 && (
        <Fold id="hq-wins" title="Wins to celebrate" count={wins.reduce((n, x) => n + x.wins.length, 0)} defaultOpen={false}>
          <ul className="hq-need-list">
            {wins.slice(0, 8).map(({ emp, wins: ws }) => (
              <li key={emp.id} className="hq-need thanks">
                <div className="hq-need-main">
                  <div className="hq-need-body">
                    <strong className="hq-name-plain">{emp.name}</strong>
                    {ws.map(w => {
                      const st = sent[`${emp.id}|${w.title}`]
                      return (
                        <div key={w.key} className="hq-win-row">
                          <span className="hq-sub">{w.title}{w.note ? ` (${w.note})` : ''}</span>
                          <button type="button" className="hq-btn positive" disabled={st === 'saving' || st === 'done'} onClick={() => shout(emp, w)} aria-label={`Send shout-out to ${emp.name}: ${w.title}`}>
                            {st === 'done' ? 'Logged, copied' : st === 'saving' ? 'Saving...' : st === 'error' ? 'Try again' : 'Send shout-out'}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </>
  )
}
