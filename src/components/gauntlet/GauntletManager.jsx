import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { mountainDate, LESSON_TITLES } from '../../gauntlet/index.js'
import { playerKey, normName } from '../../gauntlet/hubLogic.js'
import {
  playerRows, teamHabit, weeklyDigest, assignmentDone, assignError, skillLabel, lessonTitle, sparkPoints, MAX_NOTE,
} from '../../gauntlet/managerLogic.js'
import { loadManagerScores, loadManagerLessons, loadAssignments, loadRoster, createAssignment, archiveAssignment } from '../../gauntletData.js'
import './Board.css'
import './Gauntlet.css'
import './gxv2.css'

const K_CODE = 'gx_mgr_code'
const readCode = () => { try { return sessionStorage.getItem(K_CODE) || '' } catch { return '' } }
const LESSONS = Object.keys(LESSON_TITLES).map(Number)

/**
 * Manager view of the Gauntlet: HQ card, per-player skills and lesson progress, coach-picked challenges, weekly digest text.
 * Mount it only for managers. The coach code is separate from the login password: the manager types it once per session (kept in sessionStorage). Never bundle it.
 * Needs supabase/gauntlet_manager.sql; until it is run (and a code set) the card says "needs setup" and nothing else breaks.
 */
export default function GauntletManager() {
  const [code, setCode] = useState(() => readCode())
  const [typed, setTyped] = useState('')
  const [state, setState] = useState({ phase: 'loading' })   // loading | ok | missing | nokey | locked | error
  const [data, setData] = useState({ scores: [], lessons: [], picks: [], roster: [] })
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [form, setForm] = useState({ kind: 'lesson', lesson: 1, target_type: 'everyone', target: '', note: '', due: '' })
  const [formMsg, setFormMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const today = mountainDate()

  const load = useCallback(async c => {
    setState({ phase: 'loading' })
    const [sc, ls, pk, ro] = await Promise.all([loadManagerScores(c), loadManagerLessons(c), loadAssignments(), loadRoster()])
    if (sc.status === 'ok') {
      setData({ scores: sc.rows, lessons: ls.status === 'ok' ? ls.rows : [], picks: pk.status === 'ok' ? pk.rows : [], roster: ro.names || [] })
      setState({ phase: 'ok' })
    } else if (sc.status === 'forbidden') setState({ phase: 'locked', wrong: !!c })
    else setState({ phase: sc.status === 'missing' || sc.status === 'nokey' ? sc.status : 'error' })
  }, [])
  useEffect(() => { load(code) }, [code, load])

  const rows = useMemo(() => playerRows(data.scores, data.lessons, today), [data, today])
  const habit = useMemo(() => teamHabit(data.scores, today), [data, today])
  const digest = useMemo(() => weeklyDigest({ today, scoreRows: data.scores, rosterSize: data.roster.length }), [data, today])
  const known = useMemo(() => new Map([...rows.map(r => [r.key, r.player]), ...data.roster.map(n => [playerKey(n), n])]), [rows, data.roster])

  const submitCode = e => {
    e.preventDefault()
    const c = typed.trim()
    if (!c) return
    try { sessionStorage.setItem(K_CODE, c) } catch { /* ignore */ }
    setTyped(''); setCode(c)
  }
  const suggest = r => {
    setOpen(true)
    setForm(f => ({ ...f, kind: 'lesson', lesson: r.suggest || 1, target_type: 'person', target: r.player }))
    setFormMsg(`Pre-filled for ${r.player}. Edit it, then pin it.`)
  }
  const pin = async e => {
    e.preventDefault()
    const err = assignError(form)
    if (err) { setFormMsg(err); return }
    setBusy(true)
    const r = await createAssignment(code, form)
    setBusy(false)
    if (r.status === 'ok') { setFormMsg('Pinned. Operators see it at the top of the Gauntlet.'); setForm(f => ({ ...f, note: '', due: '' })); load(code) }
    else setFormMsg(r.status === 'forbidden' ? 'The coach code was refused.' : "Couldn't pin it right now. Try again.")
  }
  const archive = async id => { setBusy(true); await archiveAssignment(code, id); setBusy(false); load(code) }
  const copy = () => navigator.clipboard?.writeText(digest).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }, () => {})

  const head = <h3>Gauntlet</h3>
  if (state.phase === 'loading') return <section className="gx-card gm" aria-busy="true">{head}<div className="gx-skel"><i /><i /><i /></div></section>
  if (state.phase === 'missing') return <section className="gx-card gm">{head}<p className="gx-sub">Coach view needs setup: run <b>supabase/gauntlet_manager.sql</b> once in the Supabase SQL editor. Nothing else is affected.</p></section>
  if (state.phase === 'nokey') return <section className="gx-card gm">{head}<p className="gx-sub">Almost there: set the coach code once (the one-line INSERT is at the top of <b>supabase/gauntlet_manager.sql</b>).</p></section>
  if (state.phase === 'error') return <section className="gx-card gm">{head}<div className="gx-error" role="alert">Couldn't load the Gauntlet data. <button type="button" className="gx-link" onClick={() => load(code)}>Try again</button></div></section>
  if (state.phase === 'locked') {
    return (
      <section className="gx-card gm">
        {head}
        <p className="gx-sub">{state.wrong ? 'That code was not accepted.' : 'Enter the Gauntlet coach code (not your login password) to see skills and progress. You only need to do this once per session.'} This view is for coaches only.</p>
        <form onSubmit={submitCode}>
          <label>Coach code<input type="password" autoComplete="off" value={typed} onChange={e => setTyped(e.target.value)} /></label>
          <button type="submit" className="gx-btn gx-btn--primary" disabled={!typed.trim()}>Open</button>
        </form>
      </section>
    )
  }
  return (
    <section className="gx-card gm" aria-labelledby="gm-h">
      <div className="gm-hq">
        <div>
          <h3 id="gm-h">Gauntlet this week</h3>
          <p className="gm-stat">{habit.played}{data.roster.length ? ` of ${data.roster.length}` : ''} <small className="gx-sub">played</small></p>
          <p className="gx-sub">{habit.skill ? `Team habit: ${skillLabel(habit.skill)} (${habit.runs} runs).` : habit.weekRuns ? 'No common habit this week.' : 'No Dailies yet this week.'}</p>
        </div>
        <button type="button" className="gx-btn gx-btn--primary" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'Close' : 'Open coach view'}</button>
      </div>
      {open && (
        <>
          <div>
            <h4>People</h4>
            {rows.length === 0 ? <p className="gx-empty">No Gauntlet results yet.</p> : rows.map(r => (
              <div className="gm-row" key={r.key}>
                <div className="gm-name">{r.player}<small>{r.daysThisWeek} of 5 days this week · {r.runs} Dailies</small>
                  {r.habit && <small>Often: {skillLabel(r.habit.skill)} ({r.habit.count} of {r.habit.of})</small>}</div>
                <svg className="gm-spark" viewBox="0 0 70 22" role="img" aria-label={r.spark.length ? `Last ${r.spark.length} runs, percent over best: ${r.spark.join(', ')}` : 'No runs'}><polyline points={sparkPoints(r.spark)} /></svg>
                <div className="gm-chips" aria-label="Lessons mastered">
                  {LESSONS.map(n => <span key={n} className={'gm-chip' + (r.mastered.includes(n) ? '' : ' gm-chip--no')} title={lessonTitle(n)}>L{n}{r.mastered.includes(n) ? ' ✓' : ''}</span>)}
                </div>
                {r.suggest && <button type="button" className="gx-btn" onClick={() => suggest(r)}>Suggest practice</button>}
              </div>
            ))}
            <p className="gx-sub">Practice, not performance review. Lessons count as mastered after passing on 2 different days. Names are listed A to Z on purpose.</p>
          </div>

          <div>
            <h4>Pin a challenge</h4>
            <form onSubmit={pin}>
              <label>For
                <select value={form.target_type} onChange={e => setForm({ ...form, target_type: e.target.value })}>
                  <option value="everyone">Everyone</option><option value="person">One person</option>
                </select></label>
              {form.target_type === 'person' && (
                <label>Person
                  <select value={playerKey(form.target)} onChange={e => setForm({ ...form, target: known.get(e.target.value) || '' })}>
                    <option value="">Pick a name</option>
                    {[...known].sort((a, b) => (a[1].toLowerCase() < b[1].toLowerCase() ? -1 : 1)).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                  </select></label>
              )}
              <label>What
                <select value={form.kind === 'lesson' ? `l${form.lesson}` : 'daily'} onChange={e => (e.target.value === 'daily' ? setForm({ ...form, kind: 'daily' }) : setForm({ ...form, kind: 'lesson', lesson: Number(e.target.value.slice(1)) }))}>
                  {LESSONS.map(n => <option key={n} value={`l${n}`}>Lesson {n}: {lessonTitle(n)}</option>)}
                  <option value="daily">Play the Daily</option>
                </select></label>
              <label>Due (optional)<input type="date" value={form.due} onChange={e => setForm({ ...form, due: e.target.value })} /></label>
              <label>Note (optional, {MAX_NOTE} characters)<textarea maxLength={MAX_NOTE} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} /></label>
              <button type="submit" className="gx-btn gx-btn--primary" disabled={busy}>Pin it</button>
              {formMsg && <p className="gx-sub" role="status">{formMsg}</p>}
            </form>
          </div>

          <div>
            <h4>Picked now</h4>
            {data.picks.length === 0 ? <p className="gx-empty">Nothing pinned.</p> : data.picks.map(a => {
              const who = a.target_type === 'everyone' ? rows : rows.filter(r => r.key === playerKey(a.target))
              const doneN = who.filter(r => assignmentDone(a, r.player, { lessonRows: data.lessons, scoreRows: data.scores })).length
              return (
                <div className="gm-row" key={a.id}>
                  <div className="gm-name">{a.kind === 'lesson' ? `Lesson ${a.lesson}: ${lessonTitle(a.lesson)}` : 'Play the Daily'}
                    <small>{a.target_type === 'everyone' ? 'Everyone' : known.get(playerKey(a.target)) || normName(a.target)}{a.due ? ` · due ${a.due}` : ''}{a.note ? ` · ${a.note}` : ''}</small></div>
                  <span className="gm-chip">{doneN} of {who.length} done</span>
                  <button type="button" className="gx-btn" disabled={busy} onClick={() => archive(a.id)}>Remove</button>
                </div>
              )
            })}
          </div>

          <div>
            <h4>Weekly digest</h4>
            <pre aria-label="Weekly digest text">{digest}</pre>
            <button type="button" className="gx-btn" onClick={copy}>{copied ? 'Copied' : 'Copy for the team chat'}</button>
            <p className="gx-sub">Only good news carries a name. Habits are for the team.</p>
          </div>
        </>
      )}
    </section>
  )
}
