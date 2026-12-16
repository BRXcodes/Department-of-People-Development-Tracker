import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  pickSlcWeek, workingPeople, offCount, makeMatcher, dayDuties, lastSameWeekday, copyRoutes, fillTrucks, fillGaps,
  pairCounts, placePerson, benchPerson, swapPeople, replaceSeat, routeOf, planWarnings, shareText, emptyRoute, placedKeys, crewsOfDay, mondayOf,
  addDays, dayStr, weekdayName, shortDay, firstName, titleCase, ROLE_LABEL,
} from '../dayPlanLogic'
import { loadDay, boardNameResolver, savePlan } from '../dayPlanData'
import FIcon from './FleetIcons'
import './Fleet.css'
import './DayPlanner.css'

const TRUCK_TEAM = 'Truck Maintenance'
const PD_TEAM = 'People Development'
const ROLE_ORDER = ['lead', 'crew', 'ops', 'maint', 'other']
const SEATS = 2

function dayChips() {
  const today = dayStr(new Date())
  return Array.from({ length: 8 }, (_, i) => {
    const d = addDays(today, i)
    return { d, label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : new Date(d + 'T12:00').toLocaleDateString('en-US', { weekday: 'short' }), sub: new Date(d + 'T12:00').getDate() }
  })
}

export default function DayPlanner({ teams, members, tasks }) {
  const [date, setDate] = useState(() => addDays(dayStr(new Date()), 1))
  const [data, setData] = useState(null)      // loadDay() result
  const [plan, setPlan] = useState(null)      // { v, routes }
  const [version, setVersion] = useState(null)
  const [save, setSave] = useState({ state: 'idle' }) // idle | saving | saved | conflict | error
  const [sheet, setSheet] = useState(null)    // { kind: 'seat', routeId, key? } | { kind: 'person', key }
  const [copied, setCopied] = useState(false)
  const dirty = useRef(false)

  // ---- trucks from the Fleet board ----
  const trucks = useMemo(() => {
    const team = teams.find(t => t.name === TRUCK_TEAM)
    const open = tasks.filter(t => t.down && !t.resolved_at)
    return members.filter(m => m.team_id === team?.id)
      .map(m => ({ id: m.id, name: m.name, num: Number(String(m.name).match(/\d+/)?.[0] ?? 999), down: open.some(t => t.memberId === m.id), downWhy: open.find(t => t.memberId === m.id)?.name }))
      .sort((a, b) => a.num - b.num)
  }, [teams, members, tasks])
  const pdBoard = useMemo(() => members.filter(m => m.team_id === teams.find(t => t.name === PD_TEAM)?.id), [teams, members])

  const load = useCallback(async d => {
    setData(null); setPlan(null); setVersion(null); setSave({ state: 'idle' }); dirty.current = false
    const r = await loadDay(d)
    setData({ ...r, date: d })
    setPlan(r.saved?.plan || { v: 1, routes: [] })
    setVersion(r.saved?.version ?? null)
  }, [])
  useEffect(() => { load(date) }, [date, load])

  // ---- derived ----
  const model = useMemo(() => {
    if (!data) return null
    const slc = pickSlcWeek(data.slc ? [data.slc] : [], date)
    const people = workingPeople(slc, date)
    const match = makeMatcher(people)
    const resolveAtt = id => data.attMembers.find(a => a.id === id)?.name || null
    const duties = dayDuties(data.schedule, { resolveAtt, resolveBoard: boardNameResolver(data.roster, pdBoard), match })
    const last = lastSameWeekday(data.routeDays, date)
    const pdKeys = new Set(data.roster.map(r => match(r.name)).filter(Boolean))
    return {
      slc, people, match, duties, last, pdKeys,
      byKey: Object.fromEntries(people.map(p => [p.key, p])),
      off: offCount(slc, date),
      counts: pairCounts(data.routeDays, date, match),
    }
  }, [data, date, pdBoard])

  // ---- saving: a short pause after the last change ----
  useEffect(() => {
    if (!dirty.current || !plan || !data || data.planTableMissing) return
    const t = setTimeout(async () => {
      setSave({ state: 'saving' })
      const r = await savePlan(date, plan, version)
      if (r.ok) { setVersion(r.version); setSave({ state: 'saved', at: Date.now() }); dirty.current = false }
      else if (r.conflict) setSave({ state: 'conflict' })
      else setSave({ state: 'error', message: r.error?.message })
    }, 700)
    return () => clearTimeout(t)
  }, [plan]) // eslint-disable-line react-hooks/exhaustive-deps

  function update(next) { dirty.current = true; setPlan(next) }

  if (!data || !model || !plan) return <div className="hq-loading"><div className="loading-spinner" /><p>Loading the day...</p></div>

  const { people, byKey, duties, last } = model
  const dayName = weekdayName(date)
  const placed = placedKeys(plan)
  const bench = people.filter(p => !placed.has(p.key))
  const warnings = planWarnings(plan, { people, trucks, duties, hasSlc: !!model.slc, dayName })
  const bad = warnings.filter(w => w.level === 'bad').length
  const ctx = { counts: model.counts, pdKeys: model.pdKeys }
  const truckById = Object.fromEntries(trucks.map(t => [t.id, t]))
  const nameOf = k => byKey[k]?.name || titleCase(k)
  const target = plan.routes.length

  function start() {
    const routes = last ? copyRoutes(last, people, model.match) : []
    // Same number of routes as last time; the empty ones get filled with "Fill the gaps".
    const lastCount = last ? crewsOfDay(last, model.match).length : 0
    while (routes.length < lastCount) routes.push(emptyRoute())
    let next = { v: 1, routes: fillTrucks(routes, trucks) }
    if (!last) next = fillAll(next, Math.floor(people.filter(p => p.role === 'lead' || p.role === 'crew').length / 2))
    update(next)
  }
  function fillAll(p, n) {
    const filled = fillGaps(p, people, ctx, n)
    return { ...filled, routes: fillTrucks(filled.routes, trucks) }
  }
  const setCount = n => {
    if (n > target) update({ ...plan, routes: [...plan.routes, ...Array.from({ length: n - target }, emptyRoute)] })
    else {
      const lastRoute = plan.routes[plan.routes.length - 1]
      if (lastRoute && lastRoute.crew.length === 0) update({ ...plan, routes: plan.routes.slice(0, -1) })
    }
  }
  const setTruck = (routeId, truckId) => update({ ...plan, routes: plan.routes.map(r => (r.id === routeId ? { ...r, truck: truckId || null } : r)) })
  const removeRoute = routeId => update({ ...plan, routes: plan.routes.filter(r => r.id !== routeId) })
  function startOver() {
    if (!window.confirm(`Clear the plan for ${shortDay(date)}?`)) return
    update({ v: 1, routes: [] })
  }
  async function share() {
    const text = shareText(plan, { date, people, trucks, duties })
    try {
      if (navigator.share && window.matchMedia('(max-width: 900px)').matches) await navigator.share({ text })
      else { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000) }
    } catch { /* closed the share sheet */ }
  }

  // ---- sheet actions ----
  function pick(key) {
    if (!sheet) return
    if (sheet.kind === 'seat') {
      if (sheet.key) {
        // Swap the person in this seat with `key` (from the bench or another route).
        update(routeOf(plan, key) ? swapPeople(plan, sheet.key, key) : replaceSeat(plan, sheet.key, key))
      } else update(placePerson(plan, key, sheet.routeId))
    }
    setSheet(null)
  }
  function moveTo(routeId) { update(placePerson(plan, sheet.key, routeId)); setSheet(null) }
  function newRouteFor(key) { const r = emptyRoute(); update(placePerson({ ...plan, routes: [...plan.routes, r] }, key, r.id)); setSheet(null) }

  const saveText = data.planTableMissing ? 'Not saved: run supabase/day_plans.sql'
    : save.state === 'saving' ? 'Saving...' : save.state === 'saved' ? 'Saved' : save.state === 'error' ? `Not saved: ${save.message || 'error'}`
    : version ? 'Saved' : ''

  return (
    <div className="dp">
      <div className="page-head">
        <div>
          <h2 className="page-title">Day Planner</h2>
          <p className="page-sub">
            {model.slc ? `${people.length} working · ${model.off} off` : 'No SLC Calendar for this week'}
            {plan.routes.length > 0 && ` · ${plan.routes.length} route${plan.routes.length === 1 ? '' : 's'} · ${bench.length} on the bench`}
            {saveText && <span className={`dp-save ${save.state}`}> · {saveText}</span>}
          </p>
        </div>
        {plan.routes.length > 0 && (
          <div className="dp-head-actions">
            <button className="btn btn-ghost" onClick={share}>{copied ? 'Copied' : 'Share'}</button>
            <button className="btn btn-ghost" onClick={startOver}>Start over</button>
          </div>
        )}
      </div>

      <div className="dp-days" role="tablist">
        {dayChips().map(c => (
          <button key={c.d} role="tab" aria-selected={c.d === date} className={`dp-day ${c.d === date ? 'active' : ''}`} onClick={() => setDate(c.d)}>
            <b>{c.label}</b><small>{c.sub}</small>
          </button>
        ))}
      </div>

      {save.state === 'conflict' && (
        <div className="dp-banner bad">Someone else changed this plan. <button className="fl-link" onClick={() => load(date)}>Load their version</button></div>
      )}

      {!model.slc ? (
        <div className="hq-empty"><strong>No SLC Calendar for the week of {shortDay(mondayOf(date))}.</strong><span>Import it on Planning › SLC Calendar, then come back.</span></div>
      ) : (
        <>
          <MustBeIn duties={duties} people={people} nameOf={nameOf} />

          {plan.routes.length === 0 ? (
            <div className="dp-start">
              <p>{last ? `${dayName} plan, starting from what ran on ${shortDay(last.day)}.` : `No routes on a recent ${dayName} to start from.`}</p>
              <button className="btn btn-primary dp-big" onClick={start}>
                {last ? `Start from ${shortDay(last.day)}` : 'Suggest crews'}
              </button>
              <span className="dp-hint">{last ? 'Same crews where both people work, everyone else on the bench. Then fix it up.' : 'Pairs leads with crew members. Then fix it up.'}</span>
            </div>
          ) : (
            <>
              <div className="dp-toolbar">
                <div className="dp-stepper" aria-label="Number of routes">
                  <button onClick={() => setCount(target - 1)} disabled={!plan.routes.length || plan.routes[plan.routes.length - 1].crew.length > 0} aria-label="One fewer route">−</button>
                  <span><b>{target}</b> routes</span>
                  <button onClick={() => setCount(target + 1)} aria-label="One more route">+</button>
                </div>
                <button className="btn btn-primary" onClick={() => update(fillAll(plan, target))}
                  disabled={!bench.some(p => p.role === 'lead' || p.role === 'crew') || !plan.routes.some(r => r.crew.length === 0 || (r.crew.length === 1 && byKey[r.crew[0]]?.role !== 'ops'))}>
                  Fill the gaps
                </button>
              </div>

              {warnings.length > 0 && (
                <ul className="dp-warnings">
                  {warnings.map((w, i) => <li key={i} className={w.level}>{w.text}</li>)}
                </ul>
              )}
              {warnings.length === 0 && <p className="dp-ready"><FIcon name="check" size={15} stroke={2.6} /> Ready: every route has a truck and a crew.</p>}

              <div className="dp-layout">
                <div className="dp-routes">
                  {plan.routes.map((r, i) => {
                    const rw = warnings.filter(w => w.route === r.id)
                    const seats = Math.max(SEATS, r.crew.length)
                    return (
                      <div key={r.id} className={`dp-route ${rw.some(w => w.level === 'bad') ? 'bad' : rw.length ? 'warn' : ''}`}>
                        <div className="dp-route-head">
                          <span className="dp-route-n">{i + 1}</span>
                          <select className="dp-truck" value={r.truck || ''} onChange={e => setTruck(r.id, e.target.value)} aria-label={`Truck for route ${i + 1}`}>
                            <option value="">No truck</option>
                            {trucks.map(t => {
                              const usedBy = plan.routes.findIndex(x => x.truck === t.id && x.id !== r.id)
                              return <option key={t.id} value={t.id} disabled={t.down && r.truck !== t.id}>{t.name}{t.down ? " · can't drive" : usedBy >= 0 ? ` · route ${usedBy + 1}` : ''}</option>
                            })}
                          </select>
                          {r.crew.length === 0 && <button className="dp-x" onClick={() => removeRoute(r.id)} aria-label="Remove route">×</button>}
                        </div>
                        <div className="dp-seats">
                          {Array.from({ length: seats }, (_, s) => {
                            const k = r.crew[s]
                            return k ? (
                              <button key={k} className="dp-seat filled" onClick={() => setSheet({ kind: 'seat', routeId: r.id, key: k })}>
                                <Person p={byKey[k]} name={nameOf(k)} tags={duties.byKey[k]} />
                              </button>
                            ) : (
                              <button key={`e${s}`} className="dp-seat empty" onClick={() => setSheet({ kind: 'seat', routeId: r.id })}>+ Add</button>
                            )
                          })}
                          {r.crew.length >= SEATS && <button className="dp-third" onClick={() => setSheet({ kind: 'seat', routeId: r.id })}>+ 3rd person</button>}
                        </div>
                      </div>
                    )
                  })}
                </div>

                <aside className="dp-bench">
                  <h3>Bench <span>{bench.length}</span></h3>
                  {bench.length === 0 ? <p className="dp-muted">Everyone working is on a route.</p> : (
                    ROLE_ORDER.map(role => {
                      const list = bench.filter(p => p.role === role)
                      if (!list.length) return null
                      return (
                        <div key={role} className="dp-bench-group">
                          <h4>{ROLE_LABEL[role]}</h4>
                          {list.map(p => (
                            <button key={p.key} className="dp-chip" onClick={() => setSheet({ kind: 'person', key: p.key })}>
                              <Person p={p} name={p.name} tags={duties.byKey[p.key]} />
                            </button>
                          ))}
                        </div>
                      )
                    })
                  )}
                </aside>
              </div>
            </>
          )}
        </>
      )}

      {sheet && (
        <Sheet onClose={() => setSheet(null)} title={
          sheet.kind === 'person' ? `Put ${firstName(nameOf(sheet.key))} on...`
            : sheet.key ? `${firstName(nameOf(sheet.key))}: swap or move`
            : `Who rides on ${truckById[plan.routes.find(r => r.id === sheet.routeId)?.truck]?.name || `route ${plan.routes.findIndex(r => r.id === sheet.routeId) + 1}`}?`
        }>
          {sheet.kind === 'person' ? (
            <div className="dp-sheet-list">
              {plan.routes.map((r, i) => (
                <button key={r.id} className="dp-sheet-row" onClick={() => moveTo(r.id)}>
                  <b>{truckById[r.truck]?.name || `Route ${i + 1}`}</b>
                  <span>{r.crew.length ? r.crew.map(k => firstName(nameOf(k))).join(' + ') : 'Empty'}</span>
                  {r.crew.length < SEATS && <em>open seat</em>}
                </button>
              ))}
              <button className="dp-sheet-row new" onClick={() => newRouteFor(sheet.key)}><b>+ New route</b></button>
            </div>
          ) : (
            <>
              {sheet.key && (
                <div className="dp-sheet-actions">
                  <button className="btn btn-ghost" onClick={() => { update(benchPerson(plan, sheet.key)); setSheet(null) }}>Move to bench</button>
                </div>
              )}
              <PersonPicker
                people={people}
                exclude={sheet.key}
                plan={plan}
                truckById={truckById}
                duties={duties}
                partner={plan.routes.find(r => r.id === sheet.routeId)?.crew.find(k => k !== sheet.key)}
                ctx={ctx}
                onPick={pick}
              />
            </>
          )}
        </Sheet>
      )}
    </div>
  )
}

function Person({ p, name, tags }) {
  return (
    <span className="dp-person">
      <span className="dp-name">{name}</span>
      <span className="dp-tags">
        {p ? <em className={`dp-role r-${p.role}`}>{p.shift}</em> : <em className="dp-role r-off">Not on the SLC</em>}
        {(tags || []).map((t, i) => <em key={i} className={`dp-duty d-${t.kind}`}>{t.kind === 'mm' ? 'Morning Meeting' : `${t.text}${t.with ? ` · ${t.with}` : ''}`}</em>)}
      </span>
    </span>
  )
}

// Everyone who could take this seat: the bench first, then people on other routes (to swap).
function PersonPicker({ people, exclude, plan, truckById, duties, partner, ctx, onPick }) {
  const [q, setQ] = useState('')
  const partnerP = people.find(p => p.key === partner)
  const where = k => { const r = routeOf(plan, k); if (!r) return null; const i = plan.routes.indexOf(r); return truckById[r.truck]?.name || `Route ${i + 1}` }
  const list = people
    .filter(p => p.key !== exclude && p.key !== partner && (!q || p.name.toLowerCase().includes(q.toLowerCase())))
    .map(p => ({ p, at: where(p.key), together: partnerP ? ctx.counts.get([p.key, partnerP.key].sort().join('|')) || 0 : 0 }))
    .sort((a, b) => (a.at ? 1 : 0) - (b.at ? 1 : 0) || ROLE_ORDER.indexOf(a.p.role) - ROLE_ORDER.indexOf(b.p.role) || a.p.name.localeCompare(b.p.name))
  return (
    <>
      <input className="field-input dp-search" placeholder="Find someone..." value={q} onChange={e => setQ(e.target.value)} />
      <div className="dp-sheet-list">
        {list.map(({ p, at, together }) => (
          <button key={p.key} className="dp-sheet-row" onClick={() => onPick(p.key)}>
            <Person p={p} name={p.name} tags={duties.byKey[p.key]} />
            <span className="dp-where">
              {at ? `on ${at}` : 'bench'}
              {partnerP && together > 0 && ` · with ${firstName(partnerP.name)} ${together}x lately`}
            </span>
          </button>
        ))}
        {list.length === 0 && <p className="dp-muted">Nobody else is working.</p>}
      </div>
    </>
  )
}

function MustBeIn({ duties, people, nameOf }) {
  const maint = people.filter(p => p.role === 'maint')
  const ops = people.filter(p => p.role === 'ops')
  if (!duties.meetings.length && !duties.scenarios.length && !maint.length && !ops.length) return null
  return (
    <div className="dp-must">
      <h3>Must be in</h3>
      <div className="dp-must-grid">
        {duties.meetings.length > 0 && <div><span className="dp-must-k d-mm">Morning Meeting</span>{duties.meetings.map(m => m.name).join(', ')}</div>}
        {duties.scenarios.map((s, i) => (
          <div key={i}><span className="dp-must-k d-trainer">6:30 {s.scenario}</span>{s.trainer.name} with {s.trainee.name}</div>
        ))}
        {maint.length > 0 && <div><span className="dp-must-k r-maint">Truck Maint</span>{maint.map(p => nameOf(p.key)).join(', ')}</div>}
        {ops.length > 0 && <div><span className="dp-must-k r-ops">Ops</span>{ops.map(p => `${p.name} (${p.shift})`).join(', ')}</div>}
      </div>
    </div>
  )
}

function Sheet({ title, onClose, children }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fr-overlay" onClick={onClose}>
      <div className="fr-sheet dp-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="fr-grab" aria-hidden="true" />
        <div className="fr-head">
          <h2 className="fr-title">{title}</h2>
          <button className="fr-close" onClick={onClose} aria-label="Close"><FIcon name="x" /></button>
        </div>
        <div className="dp-sheet-body">{children}</div>
      </div>
    </div>
  )
}
