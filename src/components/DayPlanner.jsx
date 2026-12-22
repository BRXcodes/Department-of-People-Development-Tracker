import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  pickSlcWeek, workingPeople, offCount, makeMatcher, dayDuties, placedKeys, placePerson, benchPerson, swapPeople,
  replaceSeat, routeOf, planWarnings, shareText, teamNames, addTeam, removeTeam, setTeam, newTeam,
  addDays, dayStr, weekdayName, shortDay, mondayOf, firstName, titleCase, ROLE_LABEL, ZONES, seniorKeys,
  calledSet, markCalledOut, unmarkCalledOut, buildStanding, copyPlan,
} from '../dayPlanLogic'
import { loadDay, boardNameResolver, savePlan, keepMine, fetchPlanRow, logAttendance, deleteAttendance } from '../dayPlanData'
import { denverToday } from '../dates'
import { ATT_TYPE_LIST, ATT_NO_SHOW, ATT_YELLOW, ATT_RED, CLIP_LIMIT } from '../dayOpsRules'
import { attendanceRow, alreadyLogged, ERR_TEXT } from '../dayOpsStore'
import { uid } from '../store'
import { toastError } from '../toast'
import FIcon from './FleetIcons'
import './Fleet.css'
import './DayPlanner.css'

const PD_TEAM = 'People Development'
const ROLE_ORDER = ['lead', 'crew', 'ops', 'maint', 'other']
// Role first (Lead, Crew, Ops, Truck Maint), then A-Z.
const byRoleName = (a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.name.localeCompare(b.name)
const SEATS = 2

function dayChips() {
  const today = denverToday()
  return Array.from({ length: 8 }, (_, i) => {
    const d = addDays(today, i)
    const dt = new Date(d + 'T12:00')
    return { d, label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : dt.toLocaleDateString('en-US', { weekday: 'short' }), sub: dt.getDate() }
  })
}
const dutyText = t => (t.kind === 'mm' ? 'Morning Meeting' : `${t.text}${t.with ? ` · ${t.with}` : ''}`)

export default function DayPlanner({ teams, members }) {
  const [date, setDate] = useState(() => addDays(denverToday(), 1))
  const [data, setData] = useState(null)      // loadDay() result plus the date it is for
  const [plan, setPlan] = useState(null)      // { v, routes: [{ id, zone, trucks, crew }], called: [key] }
  const [version, setVersion] = useState(null)
  const [save, setSave] = useState({ state: 'idle' })
  const [sheet, setSheet] = useState(null)    // { kind: 'seat', routeId, key? } | { kind: 'person', key } | { kind: 'copy' }
  const [sheetErr, setSheetErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)  // { text, bad? }
  const [toast, setToast] = useState(null)    // { text, undo }
  const [copied, setCopied] = useState(false)
  // Refs hold the latest plan so a save never uses a stale closure.
  const dateRef = useRef(date)
  const planRef = useRef(null)
  const versionRef = useRef(null)
  const dirty = useRef(false)       // a change that is not saved yet
  const blocked = useRef(false)     // conflict: don't auto-save until the manager chooses
  const tableMissing = useRef(false)
  const timer = useRef(null)
  const toastTimer = useRef(null)
  const chain = useRef(Promise.resolve())  // saves run one after another
  const reqId = useRef(0)                  // stale-load guard
  const pdBoard = useMemo(() => members.filter(m => m.team_id === teams.find(t => t.name === PD_TEAM)?.id), [teams, members])
  const load = useCallback(async d => {
    const my = ++reqId.current
    dateRef.current = d; planRef.current = null; dirty.current = false; blocked.current = false
    clearTimeout(timer.current); clearTimeout(toastTimer.current)
    setData(null); setPlan(null); setVersion(null); setSave({ state: 'idle' }); setNotice(null); setToast(null); setSheet(null)
    const r = await loadDay(d)
    if (my !== reqId.current) return   // a newer day was asked for; drop this answer
    const p = r.saved?.plan || { v: 2, routes: [], called: [] }
    tableMissing.current = !!r.planTableMissing
    planRef.current = p; versionRef.current = r.saved?.version ?? null
    setData({ ...r, date: d }); setPlan(p); setVersion(versionRef.current)
  }, [])
  useEffect(() => { load(date) }, [date, load])
  function finishSave(snap, r) {
    if (dateRef.current !== snap.date) return
    if (r.ok) {
      versionRef.current = r.version; setVersion(r.version)
      setSave({ state: dirty.current ? 'saving' : 'saved' })
    } else {
      dirty.current = true
      if (r.conflict) { blocked.current = true; setSave({ state: 'conflict' }) }
      else setSave({ state: 'error', message: r.error?.message })
    }
  }
  // Save now (if there is anything unsaved). Resolves when the save finished.
  const flush = useCallback(() => {
    clearTimeout(timer.current)
    chain.current = chain.current.then(async () => {
      if (!dirty.current || blocked.current || !planRef.current || tableMissing.current) return
      const snap = { date: dateRef.current, plan: planRef.current, version: versionRef.current }
      dirty.current = false
      setSave({ state: 'saving' })
      finishSave(snap, await savePlan(snap.date, snap.plan, snap.version))
    })
    return chain.current
  }, [])
  // Leaving the tab, hiding the page or closing it saves what is pending.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)
    // Closing the tab with an unsaved or conflicting plan asks first.
    const onUnload = e => { if (dirty.current || blocked.current) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', onUnload)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('beforeunload', onUnload)
      // Leaving the planner: save, and if that did not work say so (the screen is gone, so use a sticky toast).
      flush().then(() => {
        if (dirty.current || blocked.current) toastError("Day Planner changes did not save. Open the Day Planner and check the day before you leave it again.", { sticky: true })
      })
    }
  }, [flush])
  function update(next) {
    planRef.current = next
    dirty.current = !tableMissing.current
    setPlan(next)
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, 700)
  }
  async function goto(d) {
    if (d === date) return
    await flush()
    if (dirty.current && !window.confirm("This day hasn't saved yet. Switch anyway and lose your changes?")) return
    setDate(d)
  }
  async function useTheirs() { blocked.current = false; await load(date) }
  async function doKeepMine() {
    setSave({ state: 'saving' })
    const r = await keepMine(date, planRef.current)
    if (r.ok) { blocked.current = false; dirty.current = false; versionRef.current = r.version; setVersion(r.version); setSave({ state: 'saved' }) }
    else if (r.conflict) setSave({ state: 'conflict' })
    else setSave({ state: 'error', message: r.error?.message })
  }
  const model = useMemo(() => {
    if (!data) return null
    const slc = pickSlcWeek(data.slc ? [data.slc] : [], date)
    const working = workingPeople(slc, date)
    const match = makeMatcher(working)
    const seniors = seniorKeys(match)
    const people = working.map(p => ({ ...p, senior: seniors.has(p.key) }))
    const resolveAtt = id => data.attMembers.find(a => a.id === id)?.name || null
    const duties = dayDuties(data.schedule, { resolveAtt, resolveBoard: boardNameResolver(data.roster, pdBoard), match })
    const { attByKey, standing } = buildStanding({ ...data, match })
    return { slc, people, duties, attByKey, standing, byKey: Object.fromEntries(people.map(p => [p.key, p])), off: offCount(slc, date) }
  }, [data, date, pdBoard])
  function showToast(t) {
    clearTimeout(toastTimer.current)
    setToast(t)
    toastTimer.current = setTimeout(() => setToast(null), 5000)
  }
  // Log an attendance incident for this plan's date. Call-outs and no-shows also go to the bench.
  async function logCallOut(key, type) {
    const m = model.attByKey[key]
    if (!m || busy) return
    if (alreadyLogged(data.attIncidents, m.id, type, date) && !window.confirm('Already logged. Log another?')) return
    const row = attendanceRow({ id: uid(), employeeId: m.id, type, date })
    setBusy(true); setSheetErr(null)
    const r = await logAttendance(row)
    setBusy(false)
    if (r.error) { setSheetErr(ERR_TEXT); return }
    if (dateRef.current !== date) return
    setData(d => ({ ...d, attIncidents: [...d.attIncidents, row] }))
    const noShow = ATT_NO_SHOW.includes(type)
    const prevRoute = routeOf(planRef.current, key)?.id || null
    if (noShow) update(benchPerson(markCalledOut(planRef.current, key), key))
    setSheet(null)
    const label = ATT_TYPE_LIST.find(t => t.value === type)?.label
    showToast({
      text: `${firstName(model.byKey[key]?.name || titleCase(key))}: ${label} logged`,
      undo: async () => {
        const d = await deleteAttendance(row.id)
        if (d.error) { setNotice({ text: ERR_TEXT, bad: true }); return }
        setData(x => ({ ...x, attIncidents: x.attIncidents.filter(i => i.id !== row.id) }))
        if (noShow) {
          let p = unmarkCalledOut(planRef.current, key)
          if (prevRoute && p.routes.some(x => x.id === prevRoute) && !placedKeys(p).has(key)) p = placePerson(p, key, prevRoute)
          update(p)
        }
      },
    })
  }
  async function copyFrom(offset) {
    const from = addDays(date, offset), my = reqId.current
    if (plan.routes.length && !window.confirm(`Replace the teams on ${shortDay(date)}?`)) return
    setBusy(true); setSheetErr(null)
    const r = await fetchPlanRow(from)
    setBusy(false)
    if (my !== reqId.current || dateRef.current !== date) return
    if (r.error) { setSheetErr(ERR_TEXT); return }
    if (!r.row?.plan?.routes?.length) { setSheetErr(`No plan saved for ${shortDay(from)}`); return }
    const { plan: np, dropped } = copyPlan(r.row.plan, model.people)
    update(np)
    setSheet(null)
    const n = np.routes.length
    setNotice({ text: `Copied ${n} team${n === 1 ? '' : 's'}.${dropped.length ? ` ${dropped.length} ${dropped.length === 1 ? "isn't" : "aren't"} working ${weekdayName(date)}: ${dropped.join(', ')}.` : ''}` })
  }
  if (!data || !model || !plan || data.date !== date) return <div className="hq-loading"><div className="loading-spinner" /><p>Loading the day...</p></div>

  const { people, byKey, duties, standing } = model
  const called = calledSet(plan)
  const dayName = weekdayName(date)
  const placed = placedKeys(plan)
  const bench = people.filter(p => !placed.has(p.key))
  const benchDuty = bench.filter(p => duties.byKey[p.key]).sort(byRoleName)
  const benchRest = bench.filter(p => !duties.byKey[p.key])
  const names = teamNames(plan.routes)
  const warnings = planWarnings(plan, { people, duties, hasSlc: !!model.slc, dayName, standing })
  const nameOf = k => byKey[k]?.name || titleCase(k)

  function startOver() {
    if (!window.confirm(`Clear the plan for ${shortDay(date)}?`)) return
    update({ v: 2, routes: [], called: [] })
  }
  async function share() {
    const text = shareText(plan, { date, people, duties })
    try {
      if (navigator.share && window.matchMedia('(max-width: 900px)').matches) await navigator.share({ text })
      else { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000) }
    } catch { /* closed the share sheet */ }
  }
  function pick(key) {
    if (sheet?.kind !== 'seat') return
    if (sheet.key) update(routeOf(plan, key) ? swapPeople(plan, sheet.key, key) : replaceSeat(plan, sheet.key, key))
    else update(placePerson(plan, key, sheet.routeId))
    setSheet(null)
  }
  function moveTo(routeId) { update(placePerson(plan, sheet.key, routeId)); setSheet(null) }
  function newTeamFor(zone) { const t = newTeam(zone); update(placePerson({ ...plan, routes: [...plan.routes, t] }, sheet.key, t.id)); setSheet(null) }

  const saveText = data.planTableMissing ? 'Not saved: run supabase/day_plans.sql'
    : save.state === 'saving' ? 'Saving...' : save.state === 'error' ? `Not saved: ${save.message || 'error'}`
    : save.state === 'conflict' ? 'Not saved'
    : save.state === 'saved' || version ? 'Saved' : ''

  const zoneButtons = (big = false) => (
    <div className={`dp-zones ${big ? 'big' : ''}`}>
      {ZONES.map(z => (
        <button key={z.key} className="dp-zone-btn" onClick={() => update(addTeam(plan, z.key))} title={`Add a ${z.label} team`}>
          + {z.key}{big && <small>{z.label}</small>}
        </button>
      ))}
    </div>
  )

  return (
    <div className="dp">
      <div className="page-head">
        <div>
          <h2 className="page-title">Day Planner</h2>
          <p className="page-sub">
            {model.slc ? `${people.length} working · ${model.off} off` : 'No SLC Calendar for this week'}
            {plan.routes.length > 0 && ` · ${plan.routes.length} team${plan.routes.length === 1 ? '' : 's'} · ${bench.length} on the bench`}
            {saveText && <span className={`dp-save ${save.state}`}> · {saveText}</span>}
          </p>
        </div>
        {plan.routes.length > 0 && (
          <div className="dp-head-actions">
            <button className="btn btn-ghost" onClick={() => { setSheetErr(null); setSheet({ kind: 'copy' }) }}>Copy from</button>
            <button className="btn btn-ghost" onClick={share}>{copied ? 'Copied' : 'Share'}</button>
            <button className="btn btn-ghost" onClick={startOver}>Start over</button>
          </div>
        )}
      </div>

      <div className="dp-days" role="tablist">
        {dayChips().map(c => (
          <button key={c.d} role="tab" aria-selected={c.d === date} className={`dp-day ${c.d === date ? 'active' : ''}`} onClick={() => goto(c.d)}>
            <b>{c.label}</b><small>{c.sub}</small>
          </button>
        ))}
      </div>

      {save.state === 'conflict' && (
        <div className="dp-banner bad">
          Someone else changed this plan.
          <span className="dp-banner-btns">
            <button className="dp-banner-btn" onClick={doKeepMine}>Keep mine</button>
            <button className="dp-banner-btn" onClick={useTheirs}>Use theirs</button>
          </span>
        </div>
      )}
      {save.state === 'error' && (
        <div className="dp-banner bad">Couldn't save this plan. <span className="dp-banner-btns"><button className="dp-banner-btn" onClick={flush}>Try again</button></span></div>
      )}
      {notice && <div className={`dp-banner ${notice.bad ? 'bad' : 'ok'}`} role="status">{notice.text}<span className="dp-banner-btns"><button className="dp-banner-btn" onClick={() => setNotice(null)}>OK</button></span></div>}

      {!model.slc ? (
        <div className="hq-empty"><strong>No SLC Calendar for the week of {shortDay(mondayOf(date))}.</strong><span>Import it on Planning › SLC Calendar, then come back.</span></div>
      ) : (
        <div className="dp-layout">
          <div className="dp-main">
            {plan.routes.length === 0 ? (
              <div className="dp-start">
                <p>How many teams are running {dayName}? Add them by zone.</p>
                {zoneButtons(true)}
                <button className="btn btn-ghost dp-copy-btn" onClick={() => { setSheetErr(null); setSheet({ kind: 'copy' }) }}>Copy from yesterday or last week</button>
              </div>
            ) : (
              <>
                <div className="dp-toolbar"><span className="dp-toolbar-label">Add a team</span>{zoneButtons()}</div>
                {warnings.length > 0 && (
                  <ul className="dp-warnings">{warnings.map((w, i) => <li key={i} className={w.level}>{w.text}</li>)}</ul>
                )}
                <div className="dp-routes">
                  {plan.routes.map(r => {
                    const rw = warnings.filter(w => w.route === r.id)
                    const seats = Math.max(SEATS, r.crew.length)
                    return (
                      <div key={r.id} className={`dp-route ${rw.some(w => w.level === 'bad') ? 'bad' : rw.length ? 'warn' : ''}`}>
                        <div className="dp-route-head">
                          <span className="dp-team-name">{names[r.id]}</span>
                          <select className="dp-zone-select" value={r.zone || ''} onChange={e => update(setTeam(plan, r.id, { zone: e.target.value }))} aria-label={`Zone for ${names[r.id]}`}>
                            {ZONES.map(z => <option key={z.key} value={z.key}>{z.label}</option>)}
                          </select>
                          <button className="dp-x" onClick={() => update(removeTeam(plan, r.id))} aria-label={`Remove ${names[r.id]}`} title={r.crew.length ? 'Remove team (people go back to the bench)' : 'Remove team'}>×</button>
                        </div>
                        <div className="dp-seats">
                          {Array.from({ length: seats }, (_, s) => {
                            const k = r.crew[s]
                            return k ? (
                              <button key={k} className="dp-seat filled" onClick={() => setSheet({ kind: 'seat', routeId: r.id, key: k })}>
                                <Person p={byKey[k]} name={nameOf(k)} tags={duties.byKey[k]} st={standing[k]} out={called.has(k)} />
                              </button>
                            ) : (
                              <button key={`e${s}`} className="dp-seat empty" onClick={() => setSheet({ kind: 'seat', routeId: r.id })}>+ Add</button>
                            )
                          })}
                        </div>
                        <div className="dp-route-foot">
                          <label className="dp-two-trucks">
                            <input type="checkbox" checked={r.trucks === 2} onChange={e => update(setTeam(plan, r.id, { trucks: e.target.checked ? 2 : 1 }))} />
                            2 trucks
                          </label>
                          {r.crew.length >= SEATS && <button className="dp-third" onClick={() => setSheet({ kind: 'seat', routeId: r.id })}>+ 3rd person</button>}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </div>

          <aside className="dp-bench">
            <h3>Bench <span>{bench.length}</span></h3>
            {bench.length === 0 && <p className="dp-muted">Everyone working is on a team.</p>}
            {benchDuty.length > 0 && (
              <div className="dp-bench-group duty">
                <h4>Needs to be in for morning duties</h4>
                {benchDuty.map(p => <BenchChip key={p.key} p={p} tags={duties.byKey[p.key]} st={standing[p.key]} out={called.has(p.key)} onClick={() => setSheet({ kind: 'person', key: p.key })} />)}
              </div>
            )}
            {ROLE_ORDER.map(role => {
              const list = benchRest.filter(p => p.role === role)
              if (!list.length) return null
              return (
                <div key={role} className="dp-bench-group">
                  <h4>{ROLE_LABEL[role]}</h4>
                  {list.map(p => <BenchChip key={p.key} p={p} st={standing[p.key]} out={called.has(p.key)} onClick={() => setSheet({ kind: 'person', key: p.key })} />)}
                </div>
              )
            })}
          </aside>
        </div>
      )}

      {sheet && (
        <Sheet onClose={() => setSheet(null)} title={
          sheet.kind === 'copy' ? `Copy a plan to ${shortDay(date)}`
            : sheet.kind === 'person' ? `Put ${firstName(nameOf(sheet.key))} on...`
            : sheet.key ? `${firstName(nameOf(sheet.key))}: swap or move`
            : `Who's on ${names[sheet.routeId]}?`
        }>
          {sheetErr && <p className="dp-sheet-err" role="alert">{sheetErr}</p>}
          {sheet.kind === 'copy' ? (
            <div className="dp-sheet-list">
              <button className="dp-sheet-row" disabled={busy} onClick={() => copyFrom(-1)}><b>Yesterday</b><span>{shortDay(addDays(date, -1))}</span></button>
              <button className="dp-sheet-row" disabled={busy} onClick={() => copyFrom(-7)}><b>Same day last week</b><span>{shortDay(addDays(date, -7))}</span></button>
              <p className="dp-muted">Keeps the teams and trucks. People who aren't working {weekdayName(date)} are left off.</p>
            </div>
          ) : sheet.kind === 'person' ? (
            <>
              <CallOutRow k={sheet.key} member={model.attByKey[sheet.key]} busy={busy} onLog={logCallOut} />
              <div className="dp-sheet-list">
                {plan.routes.map(r => (
                  <button key={r.id} className="dp-sheet-row" onClick={() => moveTo(r.id)}>
                    <b>{names[r.id]}</b>
                    <span>{r.crew.length ? r.crew.map(k => firstName(nameOf(k))).join(' + ') : 'Empty'}</span>
                    {r.crew.length < SEATS && <em>open seat</em>}
                  </button>
                ))}
              </div>
              <p className="dp-sheet-label">Or start a new team</p>
              <div className="dp-zones">
                {ZONES.map(z => <button key={z.key} className="dp-zone-btn" onClick={() => newTeamFor(z.key)}>+ {z.key}</button>)}
              </div>
            </>
          ) : (
            <>
              {sheet.key && (
                <div className="dp-sheet-actions">
                  <button className="btn btn-ghost" onClick={() => { update(benchPerson(plan, sheet.key)); setSheet(null) }}>Move to bench</button>
                </div>
              )}
              {sheet.key && <CallOutRow k={sheet.key} member={model.attByKey[sheet.key]} busy={busy} onLog={logCallOut} />}
              <PersonPicker people={people} exclude={sheet.key} partner={plan.routes.find(r => r.id === sheet.routeId)?.crew}
                plan={plan} names={names} duties={duties} standing={standing} onPick={pick} />
            </>
          )}
        </Sheet>
      )}
      {toast && (
        <div className="dp-toast" role="status">
          <span>{toast.text}</span>
          <button onClick={() => { const u = toast.undo; clearTimeout(toastTimer.current); setToast(null); u() }}>Undo</button>
        </div>
      )}
    </div>
  )
}
// Log lateness or a call-out for one person in two taps. Needs a matching Attendance member.
function CallOutRow({ k, member, busy, onLog }) {
  if (!member) return <p className="dp-muted dp-callout-none">Not on the Attendance list</p>
  return (
    <div className="dp-callout">
      <p className="dp-sheet-label">Log for {member.name.split(' ')[0]}</p>
      <div className="dp-callout-btns">
        {ATT_TYPE_LIST.map(t => (
          <button key={t.value} className="dp-callout-btn" disabled={busy} onClick={() => onLog(k, t.value)}>
            {t.label}<small>+{t.points}</small>
          </button>
        ))}
      </div>
    </div>
  )
}
// Small risk chips (this page is manager-only). Attendance points from 6, clips from 2 of 3.
function Standing({ st }) {
  if (!st) return null
  return (
    <>
      {st.attPts >= ATT_YELLOW && <em className={`dp-st ${st.attPts >= ATT_RED ? 'red' : 'amber'}`}>{st.attPts} pts</em>}
      {st.clipMax >= CLIP_LIMIT - 1 && <em className={`dp-st ${st.clipMax >= CLIP_LIMIT ? 'red' : 'amber'}`}>Clips {st.clipMax}/{CLIP_LIMIT}</em>}
    </>
  )
}
function Person({ p, name, tags, st, out }) {
  return (
    <span className="dp-person">
      <span className="dp-name">{name}</span>
      <span className="dp-tags">
        {(tags || []).map((t, i) => <em key={i} className={`dp-duty d-${t.kind}`}>{dutyText(t)}</em>)}
        {out && <em className="dp-duty d-out">Called out</em>}
        <Standing st={st} />
        {p?.senior && <em className="dp-senior">Senior</em>}
        {p ? <em className={`dp-role r-${p.role}`}>{p.shift}</em> : <em className="dp-role r-off">Not on the SLC</em>}
      </span>
    </span>
  )
}
function BenchChip({ p, tags, st, out, onClick }) {
  return <button className={`dp-chip ${tags ? 'duty' : ''}`} onClick={onClick}><Person p={p} name={p.name} tags={tags} st={st} out={out} /></button>
}

// Everyone who could take this seat: morning duties first, then the bench, then people on other teams (to swap).
function PersonPicker({ people, exclude, partner = [], plan, names, duties, standing = {}, onPick }) {
  const [q, setQ] = useState('')
  const list = people
    .filter(p => p.key !== exclude && !partner.includes(p.key) && (!q || p.name.toLowerCase().includes(q.toLowerCase())))
    .map(p => ({ p, at: routeOf(plan, p.key) }))
    // Bench first, then people already on a team; each part by role, then A-Z.
    .sort((a, b) => (a.at ? 1 : 0) - (b.at ? 1 : 0) || byRoleName(a.p, b.p))
  return (
    <>
      <input className="field-input dp-search" placeholder="Find someone..." value={q} onChange={e => setQ(e.target.value)} />
      <div className="dp-sheet-list">
        {list.map(({ p, at }) => (
          <button key={p.key} className="dp-sheet-row" onClick={() => onPick(p.key)}>
            <Person p={p} name={p.name} tags={duties.byKey[p.key]} st={standing[p.key]} />
            <span className="dp-where">{at ? `on ${names[at.id]}` : 'bench'}</span>
          </button>
        ))}
        {list.length === 0 && <p className="dp-muted">Nobody else is working.</p>}
      </div>
    </>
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
