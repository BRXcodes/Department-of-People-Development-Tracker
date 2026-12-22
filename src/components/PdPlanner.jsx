import React, { useEffect, useMemo, useState } from 'react'
import { loadPdData, saveDaysOff, slcLookup, rosterBoardLinks, approvePlan, loadWeekDayPlans, discardWeek, removeScheduled, saveScenarioResult } from '../pdData'
import {
  buildHistory, teamBenchmarks, focusFor, rankFocus, planWeek, defaultPlanWeek, weekDates,
  DAY_NAMES, SCENARIO_LADDER, SCENARIO_INFO, SCENARIOS_PER_PD, MEETINGS_PER_PD, MAX_SCENARIOS_PER_DAY, NO_PLAN_DAYS, weekPlanItems,
  pickSlcWeek, lastScenarioFor, taskStatusFor, scenarioImpact, teamImpact, OUTCOMES, OUTCOME_LABEL,
} from '../pdLogic'
import { denverToday, mondayOf } from '../dates'
import { linkLeaderboard, RES_AJS_STANDARD } from '../hqLogic'
import FIcon from './FleetIcons'
import { LbSyncBadge } from './LbParts'
import { archiveOrAsk, completionsFor } from '../backupData'
import './Fleet.css'
import './Pd.css'

const PD_TEAM = 'People Development'
const label = s => (['BTL 3.3', 'Raffle BTL', 'Morning Meeting'].includes(s) ? s : `Scenario ${s}`)
// 'YYYY-MM-DD' -> local Date at midnight (the Salt Lake calendar day, whatever zone the phone is in)
const localDay = str => { const [y, m, d] = str.split('-').map(Number); return new Date(y, m - 1, d) }
const fmtDay = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
const monthName = k => new Date(k + '-15T12:00:00').toLocaleDateString('en-US', { month: 'short' })

function Trend({ points }) {
  const max = Math.max(RES_AJS_STANDARD * 1.6, ...points.map(p => p.ajs || 0))
  return (
    <span className="pd-trend" title={points.map(p => `${monthName(p.k)}${p.partial ? ' so far' : ''}: ${p.ajs == null ? 'no data' : '$' + Math.round(p.ajs)} (${p.jobs} res jobs)`).join('\n')}>
      <span className="pd-trend-line" style={{ bottom: `${(RES_AJS_STANDARD / max) * 100}%` }} />
      {points.map(p => (
        <span key={p.k} className={`pd-trend-bar ${p.ajs == null ? 'empty' : p.ajs < RES_AJS_STANDARD ? 'low' : 'ok'} ${p.partial ? 'partial' : ''}`}
          style={{ height: p.ajs == null ? '8%' : `${Math.max(8, (p.ajs / max) * 100)}%` }} />
      ))}
    </span>
  )
}

export default function PdPlanner({ teams, members, tasks, setTasks, setMembers, isManager, onViewProfile }) {
  const [data, setData] = useState(null)
  const [monday, setMonday] = useState(() => defaultPlanWeek(localDay(denverToday())))
  const [draft, setDraft] = useState(null)          // { scenarios, meetings, short, skipped }
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState(null)
  const [editingDays, setEditingDays] = useState(null)
  const [openFlags, setOpenFlags] = useState(() => new Set()) // rows showing every flag on phones
  const [addFor, setAddFor] = useState(null)       // { idx, kind, traineeId, pdId } while adding one by hand
  const [discard, setDiscard] = useState(null)      // { items } while confirming, { busy } while removing

  // Load now, and again whenever this tab comes back into view (e.g. after the extension syncs from ops in another tab).
  useEffect(() => {
    loadPdData().then(setData)
    const onVis = () => { if (document.visibilityState === 'visible') loadPdData().then(setData) }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  const pdTeam = teams.find(t => t.name === PD_TEAM)
  const boardMembers = useMemo(() => members.filter(m => m.team_id === pdTeam?.id), [members, pdTeam])
  const dates = useMemo(() => weekDates(monday), [monday])
  const todayStr = denverToday()
  const lbAt = useMemo(() => (data?.snapshots || []).reduce((m, s) => (s.captured_at && (!m || s.captured_at > m) ? s.captured_at : m), null), [data])
  const thisMonday = mondayOf(todayStr)

  const model = useMemo(() => {
    if (!data) return null
    const roster = data.roster.filter(r => r.active !== false)
    const { boardIdFor, rosterIdFor } = rosterBoardLinks(roster, boardMembers)
    const nameOf = id => data.attMembers.find(a => a.id === id)?.name
    const allEntries = [...new Map(data.snapshots.flatMap(s => s.entries || []).map(e => [e.serviceResourceId, e])).values()]
    const { byEntry } = linkLeaderboard(allEntries, data.attMembers)
    const hist = buildHistory(data.snapshots, e => byEntry[e.serviceResourceId] || null)
    const bench = teamBenchmarks(hist)
    // A scenario counts for cooldown only if it happened: the manager's answer, else its board check-off.
    const resultById = Object.fromEntries((data.results || []).map(r => [r.schedule_id, r]))
    const pdBoardIds = new Set(roster.map(r => boardIdFor[r.id]).filter(Boolean))
    const pdTasks = tasks.filter(t => pdBoardIds.has(t.memberId))
    const statusOf = row => taskStatusFor(row, pdTasks, nameOf(row.member_id), label(row.scenario))
    const lastFor = attId => lastScenarioFor(attId, data.schedule, r => resultById[r.id], statusOf, todayStr)
    const focus = rankFocus(Object.values(hist.people).map(p => {
      const attId = p.sid // history is keyed by Attendance id
      return { ...focusFor(p, hist, bench, attId ? lastFor(attId) : null), attId, name: (attId && nameOf(attId)) || p.name }
    }).filter(f => f.attId))
    // Crew days come from the SLC row for exactly this week. A different week would give wrong answers, so none = unknown.
    const slcWeek = pickSlcWeek(data.slcWeeks, dates[0])
    const works = slcLookup(slcWeek, data.attMembers)
    const weekRows = data.schedule.filter(s => s.date >= dates[0] && s.date <= dates[6])
    const existing = weekRows.map(s => ({ ...s, pdRosterId: rosterIdFor[s.assignee_id] || rosterIdFor[s.assignee2_id] || null }))
    // Standards: what each PD member has this week, and what they've checked off on their board.
    const done = (rosterId, date, prefix) => {
      const bid = boardIdFor[rosterId]
      return tasks.some(t => t.memberId === bid && (t.days || []).includes(date) && t.completions?.[date] === 'done' && t.name.startsWith(prefix))
    }
    const standards = roster.map(r => {
      const mine = existing.filter(e => e.pdRosterId === r.id)
      const sc = mine.filter(e => e.scenario !== 'Morning Meeting')
      const mm = mine.filter(e => e.scenario === 'Morning Meeting')
      return {
        r, scheduled: sc.length, meetings: mm.length,
        scDone: sc.filter(e => done(r.id, e.date, label(e.scenario))).length,
        mmDone: mm.filter(e => done(r.id, e.date, 'Morning Meeting')).length,
      }
    })
    // Before / after: res AJS around each past scenario that happened (display only, never "because of").
    const impactOf = {}
    const impactAll = []
    for (const f of focus) {
      const p = hist.people[f.attId]
      const rows = data.schedule.filter(s => s.member_id === f.attId && s.scenario !== 'Morning Meeting' && s.date <= todayStr
        && resultById[s.id]?.outcome !== 'no_show')
      if (!p || !rows.length) continue
      const list = scenarioImpact(p, hist, rows)
      impactOf[f.attId] = list
      impactAll.push(...list)
    }
    return { roster, boardIdFor, nameOf, hist, focus, works, slcWeek, resultById, impactOf, impact: teamImpact(impactAll), existing, standards }
  }, [data, boardMembers, dates, tasks, todayStr])

  function buildDraft() {
    const plan = planWeek({ roster: model.roster, candidates: model.focus, works: model.works, dates, existing: model.existing, todayStr })
    setDraft(plan)
    setNotice(null)
  }

  // ---------- draft edits ----------
  const used = new Set(draft?.scenarios.map(s => s.trainee.attId) || [])
  function patchScenario(i, patch) { setDraft(d => ({ ...d, scenarios: d.scenarios.map((s, j) => (j === i ? { ...s, ...patch } : s)) })) }
  function removeScenario(i) { setDraft(d => ({ ...d, scenarios: d.scenarios.filter((_, j) => j !== i) })) }
  function removeMeeting(i) { setDraft(d => ({ ...d, meetings: d.meetings.filter((_, j) => j !== i) })) }

  async function approve() {
    if (!draft || saving) return
    if (!pdTeam) { setNotice({ bad: true, text: `No "${PD_TEAM}" team found on the Tasks boards.` }); return }
    setSaving(true); setNotice(null)
    try {
      const res = await approvePlan(draft, { pdTeamId: pdTeam.id, boardIdFor: model.boardIdFor, nameOf: model.nameOf })
      if (res.newMembers.length) setMembers(prev => [...prev, ...res.newMembers])
      setTasks(prev => [...prev, ...res.newTasks.map(t => ({ ...t, memberId: t.member_id, completions: {} }))])
      setData(d => ({ ...d, schedule: [...d.schedule, ...res.newSchedule] }))
      const made = res.newSchedule.length
      setNotice({ text: `Scheduled ${made} item${made === 1 ? '' : 's'} for the week of ${fmtDay(dates[0])}. Each PD member has them as tasks on the People Development board, with a 6 AM reminder.${res.skipped ? ` ${res.skipped} already scheduled, so left alone.` : ''}${res.newMembers.length ? ` Added ${res.newMembers.map(m => m.name).join(', ')} to that board.` : ''}` })
      setDraft(null)
    } catch (e) {
      setNotice({ bad: true, text: `Couldn't schedule: ${e.message}` })
    } finally { setSaving(false) }
  }

  // ---------- add or remove one scheduled item by hand ----------
  const KINDS = [...SCENARIO_LADDER, 'BTL 3.3', 'Raffle BTL', 'Morning Meeting']
  function openAdd(idx) {
    const pd = data.roster.filter(r => r.active !== false && !(r.daysOff || []).includes(idx))[0]
    setAddFor({ idx, kind: '2', traineeId: '', pdId: pd?.id || '' })
  }
  async function saveAdd() {
    const { idx, kind, traineeId, pdId } = addFor
    const pd = model.roster.find(r => r.id === pdId)
    if (!pd || (kind !== 'Morning Meeting' && !traineeId)) return
    if (!pdTeam) { setNotice({ bad: true, text: `No "${PD_TEAM}" team found on the Tasks boards.` }); return }
    const date = dates[idx]
    const trainee = model.focus.find(f => f.attId === traineeId) || { attId: traineeId, name: model.nameOf(traineeId) || '', redFlags: [], issues: [] }
    const one = kind === 'Morning Meeting' ? { scenarios: [], meetings: [{ pd, date }] } : { scenarios: [{ trainee, pd, scenario: kind, date }], meetings: [] }
    setSaving(true)
    try {
      const res = await approvePlan(one, { pdTeamId: pdTeam.id, boardIdFor: model.boardIdFor, nameOf: model.nameOf })
      if (res.newMembers.length) setMembers(prev => [...prev, ...res.newMembers])
      setTasks(prev => [...prev, ...res.newTasks.map(t => ({ ...t, memberId: t.member_id, completions: {} }))])
      setData(d => ({ ...d, schedule: [...d.schedule, ...res.newSchedule] }))
      if (res.skipped) { setNotice({ text: `${label(kind)} on ${fmtDay(date)} was already scheduled.` }); setAddFor(null); return }
      setNotice({ text: `Added ${label(kind)}${kind === 'Morning Meeting' ? ` led by ${pd.name.split(' ')[0]}` : ` for ${trainee.name} with ${pd.name.split(' ')[0]}`} on ${fmtDay(date)}. It's on ${pd.name.split(' ')[0]}'s board.` })
      setAddFor(null)
    } catch (e) { setNotice({ bad: true, text: `Couldn't add it: ${e.message}` }) } finally { setSaving(false) }
  }
  async function removeOne(e) {
    const who = model.nameOf(e.member_id) || 'them'
    if (!window.confirm(`Remove ${label(e.scenario)} ${e.scenario === 'Morning Meeting' ? `led by ${who}` : `for ${who}`} on ${fmtDay(e.date)}?`)) return
    // Its task on the PD board: same person's card, that day only, matching name.
    const taskIds = tasks.filter(t => [e.assignee_id, e.assignee2_id].includes(t.memberId) && (t.days || []).length === 1 && t.days[0] === e.date
      && (e.scenario === 'Morning Meeting' ? /^Morning Meeting/.test(t.name) : t.name.startsWith(label(e.scenario)) && t.name.includes(who))).map(t => t.id)
    try {
      await removeScheduled(e, taskIds)
      setTasks(prev => prev.filter(t => !taskIds.includes(t.id)))
      setData(d => ({ ...d, schedule: d.schedule.filter(s => s.id !== e.id) }))
    } catch (err) { setNotice({ bad: true, text: `Couldn't remove it: ${err.message}` }) }
  }
  // ---------- discard the week everywhere ----------
  async function askDiscard() {
    setNotice(null)
    const dayPlans = await loadWeekDayPlans(dates[0], dates[6])
    const items = weekPlanItems({ schedule: data.schedule, tasks, dayPlans, boardIds: boardMembers.map(m => m.id), dates })
    if (!items.schedule.length && !items.tasks.length && !items.dayPlans.length) {
      setNotice({ text: `Nothing planned for the week of ${fmtDay(dates[0])}.` }); return
    }
    setDiscard({ items })
  }
  async function confirmDiscard() {
    const { items } = discard
    setDiscard({ items, busy: true })
    try {
      // Save a copy first so a mistake can be undone.
      const completions = await completionsFor(items.tasks.map(t => t.id)).catch(() => [])
      const okToDelete = await archiveOrAsk('discard_week', `Week of ${dates[0]}`, {
        schedule: items.schedule, tasks: items.tasks.map(({ completions: c, ...t }) => t), completions, dayPlans: items.dayPlans,
      })
      if (!okToDelete) { setDiscard({ items }); return }
      const n = await discardWeek(items)
      const gone = new Set(items.tasks.map(t => t.id)), goneSched = new Set(items.schedule.map(s => s.id))
      setTasks(prev => prev.filter(t => !gone.has(t.id)))
      setData(d => ({ ...d, schedule: d.schedule.filter(s => !goneSched.has(s.id)) }))
      setDraft(null)
      setNotice({ text: `Discarded the week of ${fmtDay(dates[0])}: ${n.schedule} scheduled item${n.schedule === 1 ? '' : 's'}, ${n.tasks} board task${n.tasks === 1 ? '' : 's'}${n.dayPlans ? `, ${n.dayPlans} Day Planner day${n.dayPlans === 1 ? '' : 's'}` : ''}. You can build it again from scratch.` })
      setDiscard(null)
    } catch (e) {
      setNotice({ bad: true, text: `Couldn't discard the week: ${e.message}. Reload to see what's left.` })
      setDiscard(null)
    }
  }
  async function setResult(e, outcome) {
    const prev = data.results.find(r => r.schedule_id === e.id)
    setData(d => ({ ...d, results: [...d.results.filter(r => r.schedule_id !== e.id), { ...(prev || {}), schedule_id: e.id, outcome }] }))
    try { await saveScenarioResult(e.id, outcome) } catch (err) {
      setData(d => ({ ...d, results: [...d.results.filter(r => r.schedule_id !== e.id), ...(prev ? [prev] : [])] }))
      setNotice({ bad: true, text: `Couldn't save that: ${err.message}` })
    }
  }
  async function toggleDayOff(r, idx) {
    const next = r.daysOff.includes(idx) ? r.daysOff.filter(d => d !== idx) : [...r.daysOff, idx].sort()
    setData(d => ({ ...d, roster: d.roster.map(x => (x.id === r.id ? { ...x, daysOff: next, days_off: next } : x)) }))
    try { await saveDaysOff(r.id, next) } catch (e) { setNotice({ bad: true, text: `Couldn't save days off: ${e.message}` }) }
  }

  if (!data) return <div className="hq-loading"><div className="loading-spinner" /><p>Loading People Development...</p></div>
  if (data.rosterMissing) {
    return <div className="hq-empty"><strong>People Development isn't set up yet.</strong><span>Run supabase/pd_tables.sql in the Supabase SQL editor. It adds the PD roster with everyone's days off.</span></div>
  }
  if (data.error) return <div className="hq-empty">Couldn't load: {data.error.message}</div>

  const { roster, focus, hist, standards } = model
  const flagged = focus.filter(f => f.tier === 0)
  const monthsOfHistory = hist.months.length
  const weekLabel = dates[0] === thisMonday ? 'This week' : dates[0] > thisMonday ? 'Next week' : 'Past week'
  const byDay = idx => ({
    sc: (draft?.scenarios || []).map((s, i) => ({ s, i })).filter(x => x.s.dayIdx === idx),
    mm: (draft?.meetings || []).map((m, i) => ({ m, i })).filter(x => x.m.dayIdx === idx),
    ex: model.existing.filter(e => e.date === dates[idx]),
  })
  const pdOf = id => roster.find(r => r.id === id)

  return (
    <div className="pd">
      <div className="page-head">
        <div>
          <h2 className="page-title">People Development</h2>
          <p className="page-sub">
            {roster.length} PD members · standard: {SCENARIOS_PER_PD} scenarios + {MEETINGS_PER_PD} morning meeting each per week · max {MAX_SCENARIOS_PER_DAY} scenarios a day
          </p>
        </div>
        <div className="pd-week">
          <button className="fl-icon-btn" onClick={() => { const d = new Date(monday); d.setDate(d.getDate() - 7); setMonday(d); setDraft(null) }} aria-label="Previous week">‹</button>
          <span className="pd-week-label"><b>{weekLabel}</b>{fmtDay(dates[0])} – {fmtDay(dates[6])}</span>
          <button className="fl-icon-btn" onClick={() => { const d = new Date(monday); d.setDate(d.getDate() + 7); setMonday(d); setDraft(null) }} aria-label="Next week">›</button>
        </div>
      </div>

      {notice && <div className={`pd-notice ${notice.bad ? 'bad' : ''}`}>{notice.text}</div>}
      {monthsOfHistory < 3 && (
        <div className="hq-banner">
          Only {monthsOfHistory} month{monthsOfHistory === 1 ? '' : 's'} of leaderboard history so far, so "low several months in a row" can't show yet.
          Reload the Team Manager Sync extension (version 1.1) and open ops once: it pulls the last 6 months automatically.
        </div>
      )}

      {/* ---------- Standards ---------- */}
      <section className="pd-section">
        <h3 className="hq-section-title">Standards · {weekLabel.toLowerCase()}</h3>
        <div className="pd-standards">
          {standards.map(({ r, scheduled, meetings, scDone, mmDone }) => {
            const ok = scheduled >= SCENARIOS_PER_PD && meetings >= MEETINGS_PER_PD
            return (
              <div key={r.id} className={`pd-std ${ok ? 'ok' : ''}`}>
                <div className="pd-std-top">
                  <span className="pd-std-name">{r.name.split(' ')[0]}</span>
                  {r.priority === 'support' && <em className="pd-tag">Support</em>}
                </div>
                <div className="pd-std-row">
                  <span>Scenarios</span>
                  <span className="pd-pips">{Array.from({ length: SCENARIOS_PER_PD }, (_, i) => <i key={i} className={i < scDone ? 'done' : i < scheduled ? 'sched' : ''} />)}</span>
                </div>
                <div className="pd-std-row">
                  <span>Morning mtg</span>
                  <span className="pd-pips">{Array.from({ length: MEETINGS_PER_PD }, (_, i) => <i key={i} className={i < mmDone ? 'done' : i < meetings ? 'sched' : ''} />)}</span>
                </div>
                <div className="pd-days">
                  {DAY_NAMES.map((d, i) => (
                    <button key={d} disabled={!isManager || editingDays !== r.id} onClick={() => toggleDayOff(r, i)}
                      className={`pd-day ${r.daysOff.includes(i) ? 'off' : ''}`} title={r.daysOff.includes(i) ? `${d}: off` : `${d}: works`}>{d[0]}</button>
                  ))}
                  {isManager && (
                    <button className="fl-link pd-days-edit" onClick={() => setEditingDays(editingDays === r.id ? null : r.id)}>
                      {editingDays === r.id ? 'Done' : 'Edit days off'}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
        <p className="lb-foot">Filled dot = done on their board · outlined = scheduled · crossed-out day = day off.</p>
      </section>

      {/* ---------- Plan ---------- */}
      <section className="pd-section">
        <div className="pd-plan-head">
          <h3 className="hq-section-title">Plan · week of {fmtDay(dates[0])}</h3>
          {isManager && (
            draft ? (
              <div className="pd-plan-actions">
                <button className="fr-secondary" onClick={() => setDraft(null)} disabled={saving}>Discard</button>
                <button className="btn btn-primary" onClick={approve} disabled={saving || (!draft.scenarios.length && !draft.meetings.length)}>
                  {saving ? 'Scheduling...' : `Approve & schedule (${draft.scenarios.length} + ${draft.meetings.length})`}
                </button>
              </div>
            ) : (
              <div className="pd-plan-actions">
                <button className="fr-secondary" onClick={askDiscard} title="Remove this week's scenarios, morning meetings, their board tasks and Day Planner teams">Discard week</button>
                <button className="btn btn-primary" onClick={buildDraft} disabled={dates[6] < todayStr}>
                  <FIcon name="plus" size={16} stroke={2.6} /> Build {weekLabel.toLowerCase()}'s plan
                </button>
              </div>
            )
          )}
        </div>
        {model.slcWeek
          ? <p className="lb-foot">Crew days come from the SLC schedule for the week of {fmtDay(model.slcWeek.week_start.slice(0, 10))}. PD days off come from the cards above.</p>
          : dates[6] >= todayStr && <div className="pd-notice bad" role="status">The SLC schedule for the week of {fmtDay(dates[0])} isn't uploaded, so crew days are unknown. The plan can't check who is working, and every pick says to confirm. Upload it on the SLC tab first if you can.</div>}

        {draft && (draft.short.length > 0 || draft.skipped.length > 0) && (
          <div className="pd-short">
            {draft.short.map(x => (
              <span key={x.pd.id}>{x.pd.name.split(' ')[0]} is short {[x.scenariosMissing && `${x.scenariosMissing} scenario${x.scenariosMissing > 1 ? 's' : ''}`, x.meetingsMissing && `${x.meetingsMissing} morning meeting`].filter(Boolean).join(' and ')}</span>
            ))}
            {draft.skipped.map(x => <span key={x.name}>{x.name}: {x.why}</span>)}
          </div>
        )}

        <div className="pd-cal">
          {DAY_NAMES.map((d, idx) => {
            const { sc, mm, ex } = byDay(idx)
            const past = dates[idx] < todayStr
            if ((past || NO_PLAN_DAYS.includes(idx)) && !ex.length) return null // gone, or a day we don't plan (Sunday)
            const off = roster.filter(r => r.daysOff.includes(idx)).map(r => r.name.split(' ')[0])
            return (
              <div key={d} className={`pd-day-col ${past ? 'past' : ''} ${dates[idx] === todayStr ? 'today' : ''}`}>
                <div className="pd-day-head">
                  <b>{d}</b><span>{fmtDay(dates[idx]).split(', ')[1]}</span>
                </div>
                {ex.map(e => (
                  <div key={e.id} className={`pd-slot existing ${e.scenario === 'Morning Meeting' ? 'mm' : ''}`}>
                    <div className="pd-slot-top">
                      <span className="pd-slot-kind">{label(e.scenario)}</span>
                      {isManager && <button className="pd-x" onClick={() => removeOne(e)} aria-label={`Remove ${label(e.scenario)}`}><FIcon name="x" size={13} /></button>}
                    </div>
                    <span className="pd-slot-who">{e.scenario === 'Morning Meeting' ? 'Led by ' : ''}{model.nameOf(e.member_id) || '—'}</span>
                    {e.pdRosterId && e.scenario !== 'Morning Meeting' && <span className="pd-slot-pd">with {pdOf(e.pdRosterId)?.name.split(' ')[0]}</span>}
                    {e.scenario !== 'Morning Meeting' && e.date <= todayStr && !data.resultsMissing && (isManager ? (
                      <div className="pd-result" role="group" aria-label="How did it go?">
                        <span className="pd-result-q">How did it go?</span>
                        {OUTCOMES.map(o => (
                          <button key={o} className={`pd-result-btn ${model.resultById[e.id]?.outcome === o ? 'on' : ''} ${o}`} aria-pressed={model.resultById[e.id]?.outcome === o} onClick={() => setResult(e, o)}>{OUTCOME_LABEL[o]}</button>
                        ))}
                      </div>
                    ) : model.resultById[e.id] && <span className="pd-slot-pd">{OUTCOME_LABEL[model.resultById[e.id].outcome]}</span>)}
                  </div>
                ))}
                {sc.map(({ s, i }) => {
                  const availablePd = roster.filter(r => !r.daysOff.includes(idx))
                  const swaps = focus.filter(f => !f.isManager && !roster.some(r => r.attId === f.attId) && (!used.has(f.attId) || f.attId === s.trainee.attId) && model.works(f.attId, idx) !== false)
                  return (
                    <div key={i} className={`pd-slot draft ${s.trainee.tier === 0 ? 'flag' : ''}`}>
                      <div className="pd-slot-top">
                        <select className="pd-select scen" value={s.scenario} onChange={e => patchScenario(i, { scenario: e.target.value })} title={SCENARIO_INFO[s.scenario]}>
                          {SCENARIO_LADDER.map(x => <option key={x} value={x}>{label(x)}</option>)}
                        </select>
                        <button className="pd-x" onClick={() => removeScenario(i)} aria-label="Remove"><FIcon name="x" size={13} /></button>
                      </div>
                      <select className="pd-select who" value={s.trainee.attId} onChange={e => { const t = focus.find(f => f.attId === e.target.value); patchScenario(i, { trainee: t, scenario: t.suggested }) }}>
                        {swaps.map(f => <option key={f.attId} value={f.attId}>{f.tier === 0 ? '🚩 ' : ''}{f.name}</option>)}
                      </select>
                      <select className="pd-select pd" value={s.pd.id} onChange={e => patchScenario(i, { pd: roster.find(r => r.id === e.target.value) })}>
                        {availablePd.map(r => <option key={r.id} value={r.id}>with {r.name.split(' ')[0]}</option>)}
                      </select>
                      <span className="pd-slot-why">{s.trainee.redFlags[0]?.text || s.trainee.issues[0]?.text || 'Keep sharp: full run'}</span>
                      {model.works(s.trainee.attId, idx) === null && <span className="pd-slot-warn">{model.slcWeek ? "Not on the SLC schedule: confirm they're in" : 'SLC schedule not uploaded: confirm they work this day'}</span>}
                    </div>
                  )
                })}
                {mm.map(({ m, i }) => (
                  <div key={'mm' + i} className="pd-slot draft mm">
                    <div className="pd-slot-top">
                      <span className="pd-slot-kind">Morning Meeting</span>
                      <button className="pd-x" onClick={() => removeMeeting(i)} aria-label="Remove"><FIcon name="x" size={13} /></button>
                    </div>
                    <span className="pd-slot-who">Led by {m.pd.name.split(' ')[0]}</span>
                  </div>
                ))}
                {idx === 4 && <div className="pd-slot raffle"><span className="pd-slot-kind">Raffle BTL</span><span className="pd-slot-who">Every Friday</span></div>}
                {!past && off.length > 0 && <span className="pd-off">Off: {off.join(', ')}</span>}
                {isManager && !past && <button className="pd-add" onClick={() => openAdd(idx)}>+ Add</button>}
              </div>
            )
          })}
        </div>
      </section>

      {/* ---------- Focus list ---------- */}
      <section className="pd-section">
        {model.impact.n > 0 && (
          <p className="pd-impact-tile">Of {model.impact.n} scenario{model.impact.n === 1 ? '' : 's'} with a month of results after: {model.impact.improved} improved, average {model.impact.avg >= 0 ? '+' : '−'}${Math.abs(Math.round(model.impact.avg))} res AJS. Shows what came after, not what caused it.</p>
        )}
        {lbAt && <LbSyncBadge capturedAt={lbAt} />}
        <h3 className="hq-section-title">Who needs it most {flagged.length > 0 && <em className="pd-flag-count">{flagged.length} red flag{flagged.length === 1 ? '' : 's'}</em>}</h3>
        <p className="lb-foot pd-focus-key">Red flags first (low several months running, or a steep drop at the same job count), then Crew Leaders and Wingmen. Bars are monthly res AJS; the line is ${RES_AJS_STANDARD}.</p>
        {focus.length === 0 ? (
          <div className="hq-empty">No leaderboard data linked to the roster yet. It fills in once the Team Manager Sync extension has run.</div>
        ) : (
          <ol className="pd-focus">
            {focus.map((f, n) => (
              <li key={f.attId} className={`pd-focus-row ${f.tier === 0 ? 'flag' : ''} ${roster.some(r => r.attId === f.attId) ? 'is-pd' : ''}`}>
                <span className="pd-rank">{n + 1}</span>
                <div className="pd-focus-main">
                  <button className="pd-focus-name" onClick={() => onViewProfile?.(f.attId)}>{f.name}</button>
                  <span className="pd-focus-title">{roster.some(r => r.attId === f.attId) && <em className="pd-tag">Runs scenarios</em>} {f.title || 'No title'}{f.lastScenario ? ` · last scenario ${f.daysSince === 0 ? 'today' : `${f.daysSince}d ago`} (${label(f.lastScenario.scenario)}${f.lastScenario.outcome && OUTCOME_LABEL[f.lastScenario.outcome] ? `, ${OUTCOME_LABEL[f.lastScenario.outcome].toLowerCase()}` : ''})` : ' · no scenario on record'}</span>
                  {f.isManager && <em className="pd-tag">Manager: not auto-scheduled</em>}
                  {(() => { const last = model.impactOf[f.attId]?.filter(i => i.delta != null).at(-1); return last ? <span className={`pd-impact ${last.delta >= 0 ? 'up' : 'down'}`}>{`Scenario ${fmtDay(last.date)} (${label(last.scenario)}): res AJS $${Math.round(last.beforeAjs)} → $${Math.round(last.afterAjs)} ${last.partial ? 'so far this month' : 'the next full month'}`}</span> : null })()}
                  <div className={`pd-chips ${openFlags.has(f.attId) ? 'all' : ''}`}>
                    {f.redFlags.map(r => <em key={r.key} className="pd-chip red">🚩 {r.text}</em>)}
                    {f.issues.map(i => <em key={i.key} className="pd-chip">{i.text}</em>)}
                    {!f.redFlags.length && !f.issues.length && <em className="pd-chip ok">On track</em>}
                    {f.redFlags.length + f.issues.length > 2 && !openFlags.has(f.attId) && (
                      <button className="pd-chip pd-more" onClick={() => setOpenFlags(s => new Set(s).add(f.attId))}>+{f.redFlags.length + f.issues.length - 2} more</button>
                    )}
                  </div>
                </div>
                <Trend points={f.trend} />
                <span className="pd-suggest" title={SCENARIO_INFO[f.suggested]}>{label(f.suggested)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
      {addFor && (
        <div className="modal-overlay" onClick={() => !saving && setAddFor(null)}>
          <div className="modal" style={{ maxWidth: 400 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Add to {fmtDay(dates[addFor.idx])}</h2>
              <button className="modal-close" onClick={() => setAddFor(null)}>✕</button>
            </div>
            <div className="modal-body pd-add-form">
              <label className="field-label">What</label>
              <select className="field-input" value={addFor.kind} onChange={e => setAddFor(a => ({ ...a, kind: e.target.value }))}>
                {KINDS.map(k => <option key={k} value={k}>{label(k)}</option>)}
              </select>
              {addFor.kind !== 'Morning Meeting' && (
                <>
                  <label className="field-label">Who</label>
                  <select className="field-input" value={addFor.traineeId} onChange={e => setAddFor(a => ({ ...a, traineeId: e.target.value }))}>
                    <option value="">Pick someone</option>
                    {focus.filter(f => !roster.some(r => r.attId === f.attId)).map(f => <option key={f.attId} value={f.attId}>{f.tier === 0 ? '🚩 ' : ''}{f.name}</option>)}
                    {data.attMembers.filter(a => !focus.some(f => f.attId === a.id)).sort((a, b) => a.name.localeCompare(b.name)).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </>
              )}
              <label className="field-label">{addFor.kind === 'Morning Meeting' ? 'Led by' : 'Run by'}</label>
              <select className="field-input" value={addFor.pdId} onChange={e => setAddFor(a => ({ ...a, pdId: e.target.value }))}>
                {roster.map(r => <option key={r.id} value={r.id}>{r.name}{r.daysOff.includes(addFor.idx) ? ' (day off)' : ''}</option>)}
              </select>
            </div>
            <div className="modal-footer">
              <button className="btn-cancel" onClick={() => setAddFor(null)} disabled={saving}>Cancel</button>
              <button className="btn-confirm" onClick={saveAdd} disabled={saving || !addFor.pdId || (addFor.kind !== 'Morning Meeting' && !addFor.traineeId)}>{saving ? 'Adding...' : 'Add'}</button>
            </div>
          </div>
        </div>
      )}
      {discard && (
        <div className="modal-overlay" onClick={() => !discard.busy && setDiscard(null)}>
          <div className="modal" style={{ maxWidth: 440 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Discard the week of {fmtDay(dates[0])}?</h2>
              <button className="modal-close" onClick={() => setDiscard(null)} disabled={discard.busy}>✕</button>
            </div>
            <div className="modal-body">
              <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.6, margin: '0 0 8px' }}>This removes the week everywhere so you can start fresh:</p>
              <ul style={{ fontSize: 14, color: 'var(--gray-700)', lineHeight: 1.7, margin: 0, paddingLeft: 18 }}>
                <li>{discard.items.schedule.filter(s => s.scenario !== 'Morning Meeting').length} scenarios and {discard.items.schedule.filter(s => s.scenario === 'Morning Meeting').length} morning meetings (People Dev, Scenarios, Day Planner)</li>
                <li>{discard.items.tasks.length} tasks on the People Development board, with their check-offs</li>
                {discard.items.dayPlans.length > 0 && <li>Teams planned on {discard.items.dayPlans.length} Day Planner day{discard.items.dayPlans.length === 1 ? '' : 's'}</li>}
              </ul>
              <p style={{ fontSize: 13, color: 'var(--gray-500)', margin: '10px 0 0' }}>Other boards, attendance and PD days off aren't touched. This can't be undone.</p>
            </div>
            <div className="modal-footer">
              <button className="btn-cancel" onClick={() => setDiscard(null)} disabled={discard.busy}>Cancel</button>
              <button className="btn-confirm" onClick={confirmDiscard} disabled={discard.busy}>{discard.busy ? 'Discarding...' : 'Discard week'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
