import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { practice, lesson, mountainDate, weekStart as weekStartOf, SCENARIO_VERSION, LESSON_TITLES } from '../../gauntlet/index.js'
import { buildDaily } from '../../gauntlet/buildDaily.js'
import { validDailyCache } from '../../gauntlet/dailyCache.js'
import { RUN_KEY, encodeRun, decodeRun, hasProgress } from '../../gauntlet/runStore.js'
import { appliesTo, assignmentText } from '../../gauntlet/managerLogic.js'
import {
  normName, sameName, buildBoard, lessonStars, lessonPasses, isUnlocked, recordLesson, lessonPassed, safeParse, LESSON_COUNT, PASSES_NEEDED,
  DEFAULT_PASS_PCT, bandOf, myWeek, pendingScores, pruneDone, playerKey,
} from '../../gauntlet/hubLogic.js'
import { nextBandLine } from '../../gauntlet/score.js'
import { loadRoster, saveDailyScore, loadRecentScores, loadMyResults, saveLessonRun, loadAssignments } from '../../gauntletData.js'
import Play from './Play.jsx'
import RunBoundary from './RunBoundary.jsx'
import { signed } from './gxShared.js'
import './Gauntlet.css'
import './gxv2.css'

const K_PLAYER = 'gx_player'
const K_LESSONS = 'gx_lessons'
const K_DAILY = 'gx_daily_cache'   // { v, day, scenario, best }
const K_STARTED = 'gx_daily_started' // ['YYYY-MM-DD|name']: locked in the plan, so replays are practice
const K_DONE = 'gx_daily_done'     // { 'YYYY-MM-DD|name': { planOver, curveOver, totalOver, stars, ..., saved } }

const read = (k, fb) => { try { return safeParse(localStorage.getItem(k), fb) } catch { return fb } }
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* storage full or blocked: the game still works */ } }
const doneKey = (day, name) => `${day}|${normName(name).toLowerCase()}`
const prettyDay = day => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })

const Stars = ({ n, label }) => (
  <span className="gx-mini-stars" role="img" aria-label={label || `${n} of 3 stars`}>
    {[0, 1, 2].map(i => (
      <svg key={i} viewBox="0 0 24 24" className={i < n ? 'on' : ''} aria-hidden="true"><path fill="currentColor" d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z" /></svg>
    ))}
  </span>
)

function NamePicker({ roster, current, onPick, onCancel }) {
  const [typing, setTyping] = useState(false)
  const [text, setText] = useState('')
  const submit = e => { e.preventDefault(); const n = normName(text); if (n) onPick(n) }
  return (
    <section className="gx-hub gx-picker" aria-labelledby="gx-who">
      <div className="gx-card gx-picker-card">
        <p className="gx-eyebrow">The Gauntlet</p>
        <h2 id="gx-who">Who's playing?</h2>
        <p className="gx-sub">Tap your name. It is saved on this device, and scores go on the weekly board under it. Names are on the honor system.</p>
        {roster.loading && <p className="gx-empty" role="status">Loading names...</p>}
        {!roster.loading && roster.names.length > 0 && (
          <ul className="gx-chips" aria-label="Operators">
            {roster.names.map(n => (
              <li key={n}><button type="button" className={'gx-namechip' + (sameName(n, current) ? ' is-current' : '')} onClick={() => onPick(n)}>{n}</button></li>
            ))}
          </ul>
        )}
        {!roster.loading && roster.error && <p className="gx-empty">Couldn't load the name list. You can still type your name.</p>}
        {typing ? (
          <form className="gx-typeform" onSubmit={submit}>
            <label htmlFor="gx-name-input">Your name</label>
            <input id="gx-name-input" autoFocus maxLength={40} value={text} onChange={e => setText(e.target.value)} autoComplete="name" />
            <button type="submit" className="gx-btn gx-btn--primary gx-btn--big" disabled={!normName(text)}>Play as {normName(text) || '...'}</button>
          </form>
        ) : (
          <button type="button" className="gx-btn gx-btn--big gx-wide" onClick={() => setTyping(true)}>Not listed? Type your name</button>
        )}
        {onCancel && <button type="button" className="gx-link" onClick={onCancel}>Cancel</button>}
      </div>
    </section>
  )
}

export default function Gauntlet() {
  const [player, setPlayer] = useState(() => { try { return normName(localStorage.getItem(K_PLAYER)) } catch { return '' } })
  const [picking, setPicking] = useState(false)
  const [roster, setRoster] = useState({ loading: false, names: [], error: null })
  const [today, setToday] = useState(() => mountainDate())
  const [dayState, setDayState] = useState({ status: 'building' })   // 'building' | 'ready' | 'error'
  const [tries, setTries] = useState(0)
  const [picks, setPicks] = useState([])          // coach-picked challenges (supabase/gauntlet_manager.sql; empty when not set up)
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false))
  const [progress, setProgress] = useState(() => read(K_LESSONS, {}))
  const [done, setDone] = useState(() => read(K_DONE, {}))
  const [week, setWeek] = useState({ loading: true, rows: [], missingTable: false, error: null })
  const [mine, setMine] = useState({ rows: [], loaded: false })
  const [play, setPlay] = useState(null)          // { scenario, best, mode, scored, key, lessonN? } while playing
  const [building, setBuilding] = useState(false) // practice/lesson being generated
  const [notice, setNotice] = useState('')
  const [saveNote, setSaveNote] = useState(null)  // { status } after a Daily finished
  const rootRef = useRef(null)
  const playRef = useRef(null)
  playRef.current = play
  const savingRef = useRef(new Set())
  const doneRef = useRef(done)
  doneRef.current = done
  const progressRef = useRef(progress)
  progressRef.current = progress

  // Keep the play bar below the app's sticky top bar.
  useLayoutEffect(() => {
    const set = () => {
      const h = document.querySelector('.header.topbar')?.getBoundingClientRect().height || 0
      rootRef.current?.style.setProperty('--gx-sticky-top', `${Math.round(h)}px`)
    }
    set()
    window.addEventListener('resize', set)
    return () => window.removeEventListener('resize', set)
  }, [play])

  // Roster only when someone has to pick.
  const needName = !player || picking
  useEffect(() => {
    if (!needName || roster.names.length || roster.loading) return
    let alive = true
    setRoster(r => ({ ...r, loading: true }))
    loadRoster().then(r => { if (alive) setRoster({ loading: false, ...r }) })
    return () => { alive = false }
  }, [needName]) // eslint-disable-line react-hooks/exhaustive-deps

  // Today's Daily: from the device cache when it checks out, else built in a Web Worker (the screen stays smooth; falls back to the main thread).
  useEffect(() => {
    const cached = read(K_DAILY, null)
    if (validDailyCache(cached, today, SCENARIO_VERSION)) {
      setDayState({ status: 'ready', day: today, scenario: cached.scenario, best: cached.best })
      return
    }
    let alive = true
    setDayState({ status: 'building' })
    const job = buildDaily(today)
    job.promise.then(({ scenario, best }) => {
      if (!alive) return
      write(K_DAILY, { v: SCENARIO_VERSION, day: today, scenario, best })
      setDayState({ status: 'ready', day: today, scenario, best })
    }).catch(e => {
      console.warn('Gauntlet: could not build the Daily', e)
      if (alive) setDayState({ status: 'error' })
    })
    return () => { alive = false; job.cancel() }
  }, [today, tries])

  const refreshWeek = useCallback(() => {
    const day = mountainDate()
    loadRecentScores(day).then(r => setWeek({ loading: false, ...r }))
  }, [])
  useEffect(() => { if (!play) refreshWeek() }, [play, refreshWeek])
  useEffect(() => {
    if (!player || play) return
    let alive = true
    loadMyResults(player).then(r => { if (alive) setMine({ rows: r.rows, loaded: true }) })
    return () => { alive = false }
  }, [player, play, week])

  useEffect(() => {
    if (!player || play) return
    let alive = true
    loadAssignments().then(r => { if (alive) setPicks(r.status === 'ok' ? r.rows : []) })
    return () => { alive = false }
  }, [player, play])

  const pickPlayer = name => {
    setPlayer(name); setPicking(false)
    try { localStorage.setItem(K_PLAYER, name) } catch { /* ignore */ }
  }

  // ---- saving the Daily. The result is kept on this device first and marked saved only when the database confirms it
  // (a retry is safe: the database refuses a second row for the same player and day).
  const persist = useCallback(async (name, s, silent = false) => {
    const key = doneKey(s.day, name)
    if (savingRef.current.has(key)) return
    savingRef.current.add(key)
    const r = await saveDailyScore(name, s)
    savingRef.current.delete(key)
    if (!silent || r.status === 'saved') setSaveNote({ status: r.status })
    const mark = patch => setDone(d => { const n = { ...d, [key]: { ...(d[key] || s), ...patch } }; write(K_DONE, pruneDone(n)); return n })
    if (r.status === 'saved' || r.status === 'duplicate') { mark({ saved: true }); refreshWeek() }
    else if (r.status === 'rejected') mark({ rejected: true })   // the database refused it (e.g. played after midnight): keep it here, stop retrying
  }, [refreshWeek])
  // Retry unsent scores: when the app opens, when the phone comes back online, when the tab becomes visible again, and after each game.
  const flushPending = useCallback(() => {
    for (const { key, rec } of pendingScores(doneRef.current)) {
      const name = rec.player || key.split('|')[1]
      if (name && rec.day) persist(name, rec, true)
    }
  }, [persist])
  useEffect(() => {
    flushPending()
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      flushPending()
      // A phone left open overnight must not keep showing yesterday's Daily.
      const d = mountainDate()
      setToday(t => (!playRef.current && d !== t ? d : t))
    }
    const on = () => { setOnline(true); flushPending() }, off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    document.addEventListener('visibilitychange', onVisible)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); document.removeEventListener('visibilitychange', onVisible) }
  }, [flushPending])
  useEffect(() => { if (!play) flushPending() }, [play]) // eslint-disable-line react-hooks/exhaustive-deps
  const onFinish = s => {
    const p = playRef.current
    if (!p) return
    if (s.kind === 'lesson') {
      const prev = progressRef.current
      const next = recordLesson(prev, s.lessonN, s.stars, { seed: s.seed, over: s.planOver, bestCost: s.bestCost, pass: s.pass })
      progressRef.current = next
      setProgress(next); write(K_LESSONS, next)
      const limit = Number.isFinite(Number(s.pass)) && s.pass != null ? Number(s.pass) : DEFAULT_PASS_PCT
      const passed = lessonPassed(s.planOver, s.bestCost, s.pass)
      saveLessonRun(player, { lesson: s.lessonN, seed: s.seed, stars: s.stars, passed })   // for the coach view; fails soft
      const got = lessonPasses(next, s.lessonN)
      if (!passed) setNotice(`Not passed yet: finish within ${limit}% of the best plan. Try a new one.`)
      else if (got >= PASSES_NEEDED && lessonPasses(prev, s.lessonN) < PASSES_NEEDED) {
        setNotice(s.lessonN < LESSON_COUNT ? `Lesson ${s.lessonN + 1} unlocked: ${LESSON_TITLES[s.lessonN + 1].title}.` : 'All lessons passed. Nice work.')
      } else if (got < PASSES_NEEDED) setNotice('Passed! Pass one more, on a different day, to finish this lesson.')
      return
    }
    if (s.kind === 'daily' && p.scored && s.day) {
      const rec = {
        player: normName(player), day: s.day, planOver: s.planOver, curveOver: s.curveOver, totalOver: s.totalOver, stars: s.stars,
        planCost: s.planCost, bestCost: s.bestCost, overtime: s.overtime, dumps: s.dumps, skills: s.skills, plan: s.plan, saved: false,
      }
      try { localStorage.removeItem(RUN_KEY) } catch { /* ignore */ }
      const key = doneKey(s.day, player)
      setDone(d => { const n = { ...d, [key]: rec }; write(K_DONE, pruneDone(n)); return n })
      persist(player, rec)
    }
  }
  const exitPlay = () => {
    setPlay(null)
    const d = mountainDate()
    if (d !== today) setToday(d)
  }

  // ---- starting things
  const startDaily = () => {
    if (dayState.status !== 'ready') return
    const again = !!myToday() || startedToday()
    setNotice(''); setSaveNote(null)
    const resume = resumableRun()
    if (resume) { setPlay({ scenario: dayState.scenario, best: dayState.best, mode: 'daily', scored: true, resume, key: Date.now() }); return }
    setPlay({ scenario: dayState.scenario, best: dayState.best, mode: again ? 'practice' : 'daily', scored: !again, key: Date.now() })
  }
  const startLesson = n => {
    setNotice(''); setSaveNote(null)
    const { scenario, best } = lesson(n, 1 + Math.floor(Math.random() * 9000))
    setPlay({ scenario, best, mode: 'lesson', scored: false, key: Date.now() })
  }
  const startPractice = () => {
    setNotice(''); setSaveNote(null); setBuilding(true)
    setTimeout(() => {
      try {
        const { scenario, best } = practice(Math.random().toString(36).slice(2, 7))
        setPlay({ scenario, best, mode: 'practice', scored: false, key: Date.now() })
      } finally { setBuilding(false) }
    }, 30)
  }

  // A scored Daily that was started on this device and not finished (reload, phone sleep, app switch).
  function resumableRun() {
    if (dayState.status !== 'ready' || myToday()) return null
    try {
      const r = decodeRun(dayState.scenario, 'daily', localStorage.getItem(RUN_KEY), player)
      return hasProgress(r) ? r : null
    } catch { return null }
  }
  const saveRun = state => {
    const p = playRef.current
    if (!p) return
    try { if (!state) localStorage.removeItem(RUN_KEY); else localStorage.setItem(RUN_KEY, encodeRun(p.scenario, p.mode, state, player)) } catch { /* storage full or blocked: the run just can't be resumed */ }
  }
  function startedToday() {
    try { return (JSON.parse(localStorage.getItem(K_STARTED) || '[]')).includes(doneKey(today, player)) } catch { return false }
  }
  const markStarted = () => {
    try {
      const key = doneKey(today, player)
      const list = JSON.parse(localStorage.getItem(K_STARTED) || '[]').filter(k => k.slice(0, 10) >= today.slice(0, 8) + '01')
      if (!list.includes(key)) localStorage.setItem(K_STARTED, JSON.stringify([...list, key]))
    } catch { /* ignore */ }
  }
  // Already played today? Local record first, then a row for me in this week's scores.
  function myToday() {
    if (!player) return null
    const local = done[doneKey(today, player)]
    if (local) return { totalOver: local.totalOver, stars: local.stars, saved: local.saved }
    const row = week.rows.find(r => r.day === today && sameName(r.player, player))
    return row ? { totalOver: row.total_over, stars: row.stars, saved: true } : null
  }
  // Database rows plus Dailies that are only on this device yet, so the hub counts everything you played.
  function allRows() {
    const rows = [...week.rows]
    for (const [k, v] of Object.entries(done)) {
      const [day] = k.split('|')
      if (v && !v.rejected && playerKey(v.player || k.split('|')[1]) === playerKey(player) && !rows.some(r => r.day === day && sameName(r.player, player))) {
        rows.push({ player, day, total_over: v.totalOver, best_cost: v.bestCost, stars: v.stars })
      }
    }
    return rows
  }

  if (needName) {
    return (
      <div className="gx-shell" ref={rootRef}>
        <NamePicker roster={roster} current={player} onPick={pickPlayer} onCancel={player ? () => setPicking(false) : null} />
      </div>
    )
  }

  if (play) {
    return (
      <div className="gx-shell" ref={rootRef}>
        <RunBoundary key={play.key} resumed={!!play.resume} onExit={exitPlay}>
          <Play scenario={play.scenario} best={play.best} mode={play.mode} onFinish={onFinish} onExit={exitPlay} onPlanLocked={play.scored ? markStarted : undefined}
            resume={play.resume} onRunState={play.scored ? saveRun : undefined} />
        </RunBoundary>
        {saveNote && <SaveNote status={saveNote.status} />}
      </div>
    )
  }

  const my = myToday()
  const rows = allRows()
  const thisWeek = rows.filter(r => r.day >= weekStartOf(today) && r.day <= today)
  const board = buildBoard(thisWeek, player, 30, rows)
  const rank = bandOf(rows, player)
  const wk = myWeek(thisWeek, player)
  const ready = dayState.status === 'ready'
  const resume = resumableRun()
  // The first coach pick for this player that is not done yet.
  const pick = picks.filter(a => appliesTo(a, player)).find(a => (a.kind === 'lesson' ? lessonPasses(progress, a.lesson) < 1 : !my)) || null
  const pickOpen = pick && (pick.kind !== 'lesson' || isUnlocked(progress, pick.lesson))
  const nowLesson = Array.from({ length: LESSON_COUNT }, (_, i) => i + 1).find(n => isUnlocked(progress, n) && lessonPasses(progress, n) < PASSES_NEEDED)
  const sc = dayState.scenario
  return (
    <div className="gx-shell" ref={rootRef}>
      <section className="gx-hub" aria-labelledby="gx-title">
        <header className="gx-hubhead">
          <div>
            <p className="gx-eyebrow">Operator training</p>
            <h2 id="gx-title">The Gauntlet</h2>
            <p className="gx-sub">Plan the day with the fewest minutes (driving, dumps and waiting). Lower is better.</p>
          </div>
          <button type="button" className="gx-btn gx-who" onClick={() => setPicking(true)} aria-label={`Playing as ${player}. Change player`}>
            <span className="gx-avatar" aria-hidden="true">{player.slice(0, 1).toUpperCase()}</span>
            <span className="gx-who-name">{player}</span>
            <span className="gx-who-change">Change</span>
          </button>
        </header>

        {notice && <div className="gx-notice" role="status">{notice}</div>}
        {!online && <p className="gx-chip-off" role="status">Offline: practice works, scores are kept on this device and sent later.</p>}
        {pick && (
          <div className="gx-pick" role="status">
            <span>{assignmentText(pick)}{pick.note && <small>{pick.note}</small>}{pick.kind === 'lesson' && !pickOpen && <small>Pass the earlier lessons first to unlock it.</small>}</span>
            {pickOpen && <button type="button" className="gx-btn gx-btn--primary" disabled={building || (pick.kind !== 'lesson' && !ready)} onClick={() => (pick.kind === 'lesson' ? startLesson(pick.lesson) : startDaily())}>{pick.kind === 'lesson' ? 'Start' : 'Play'}</button>}
          </div>
        )}

        <div className="gx-hubgrid">
          <div className="gx-col">
            <article className="gx-card gx-rank" aria-labelledby="gx-rank-h">
              <p className="gx-eyebrow">Gauntlet rank</p>
              <h3 id="gx-rank-h"><span className="gx-chip gx-chip--size">{rank.band}</span></h3>
              <p className="gx-sub">{rank.days ? `Typical day: ${rank.median}% over the best plan (last ${rank.days}).` : 'Play your first Daily to get a rank.'} {nextBandLine(rank)}</p>
              <p className="gx-sub"><b>This week:</b> {wk.line}</p>
            </article>
            <article className="gx-card gx-daily" aria-labelledby="gx-daily-h">
              <p className="gx-eyebrow">Daily Day · {prettyDay(today)}</p>
              <h3 id="gx-daily-h">Today's day</h3>
              {dayState.status === 'building' && <div className="gx-skel" role="status" aria-label="Building today's day"><i /><i /><i /></div>}
              {dayState.status === 'error' && (
                <div className="gx-error" role="alert">Couldn't build today's day.{' '}
                  <button type="button" className="gx-link" onClick={() => setTries(n => n + 1)}>Try again</button></div>
              )}
              {ready && (
                <div className="gx-facts">
                  <span>{sc.teams.length} trucks</span><span>{sc.jobs.length} jobs</span><span>+ a curveball</span>
                </div>
              )}
              {my ? (
                <div className="gx-played">
                  <Stars n={my.stars} />
                  <p><b>Played today: {my.totalOver === 0 ? 'matched the best day' : `${signed(my.totalOver)} min`}</b>{my.totalOver > 0 ? ' over the best day.' : my.totalOver < 0 ? ' vs the best day.' : '.'}</p>
                  {my.saved === false && <p className="gx-empty">{week.missingTable ? 'Saved on this device only.' : 'Saving your score...'}</p>}
                </div>
              ) : resume ? <p className="gx-sub">Your run is saved. Pick it up where you left off; it still counts.</p>
                : startedToday() ? <p className="gx-sub">You locked in today's day but didn't finish, so it can't be scored again. Replays are practice.</p>
                : <p className="gx-sub">Same day for everyone. Your first run counts once you lock in. Plan for about 5 to 10 minutes.</p>}
              <div className="gx-actions">
                <button type="button" className="gx-btn gx-btn--primary gx-btn--big" disabled={!ready || week.loading} onClick={startDaily}>
                  {resume ? 'Continue today\'s day' : my || startedToday() ? 'Practice today again' : 'Play today\'s day'}
                </button>
              </div>
              {my && <p className="gx-empty">Another run is practice and isn't saved.</p>}
            </article>

            <article className="gx-card" aria-labelledby="gx-train-h">
              <h3 id="gx-train-h">Training</h3>
              <p className="gx-sub">Short lessons, one idea each. Pass a lesson twice, on two different days, to unlock the next.</p>
              <ol className="gx-lessons gx-path">
                {Array.from({ length: LESSON_COUNT }, (_, i) => i + 1).map(n => {
                  const open = isUnlocked(progress, n)
                  const got = lessonPasses(progress, n)
                  const info = LESSON_TITLES[n]
                  const limit = Number.isFinite(Number(info.pass)) ? Number(info.pass) : DEFAULT_PASS_PCT
                  const lockText = `Pass lesson ${n - 1} twice first`
                  return (
                    <li key={n} className={(got >= PASSES_NEEDED ? 'is-done ' : '') + (n === nowLesson ? 'is-now' : '')}>
                      <button type="button" className={'gx-lesson' + (open ? '' : ' is-locked')} disabled={!open || building}
                        onClick={() => startLesson(n)} aria-label={`Lesson ${n}: ${info.title}. ${open ? `Passed ${got} of ${PASSES_NEEDED} times. Pass means within ${limit}% of the best plan` : `Locked. ${lockText}`}`}>
                        <span className="gx-lesson-n" aria-hidden="true">{!open ? <Lock /> : got >= PASSES_NEEDED ? '✓' : n}</span>
                        <span className="gx-lesson-t"><b>{info.title}</b><small>{open ? `Passed ${got} of ${PASSES_NEEDED} · within ${limit}% of best` : lockText}</small></span>
                        {open && <Stars n={lessonStars(progress, n)} />}
                      </button>
                    </li>
                  )
                })}
              </ol>
            </article>

            <article className="gx-card" aria-labelledby="gx-prac-h">
              <h3 id="gx-prac-h">Practice</h3>
              <p className="gx-sub">A random day, not scored. Play as many as you like.</p>
              <div className="gx-actions">
                <button type="button" className="gx-btn gx-btn--big" onClick={startPractice} disabled={building}>{building ? 'Building...' : 'New day'}</button>
              </div>
            </article>
          </div>

          <div className="gx-col">
            <article className="gx-card" aria-labelledby="gx-lb-h">
              <h3 id="gx-lb-h">This week</h3>
              <p className="gx-sub">Percent over the best plan, averaged over your best 3 Dailies. Lower is better. Missing a day costs nothing; play 2 Dailies to qualify. New week every Tuesday at midnight (Mountain). Names are on the honor system.</p>
              {week.loading ? <p className="gx-empty" role="status">Loading the board...</p>
                : week.missingTable ? <p className="gx-empty">Scores aren't being saved yet. The game works, but nothing is recorded until the table is set up. Your results are kept on this device.</p>
                : week.error ? <p className="gx-empty">Couldn't load the board right now.</p>
                : board.rows.length === 0 ? <p className="gx-empty">No Daily scores yet this week. Be the first.</p>
                : (
                  <div className="gx-tablewrap">
                    <table className="gx-board-table">
                      <thead><tr><th scope="col">Player</th><th scope="col">Rank</th><th scope="col" className="num">Week</th></tr></thead>
                      <tbody>{board.top.map(r => <Row key={r.player} r={r} />)}</tbody>
                    </table>
                  </div>
                )}
              {!week.loading && !week.missingTable && !week.error && board.rows.length > 0 && !board.me && <p className="gx-empty">Play today's day to get on the board.</p>}
            </article>

            <article className="gx-card" aria-labelledby="gx-mine-h">
              <h3 id="gx-mine-h">Your recent results</h3>
              {!mine.loaded ? <p className="gx-empty" role="status">Loading...</p>
                : mine.rows.length === 0 && !Object.keys(done).some(k => k.endsWith(`|${player.toLowerCase()}`)) ? <p className="gx-empty">Your Daily results will show here.</p>
                : (
                  <ul className="gx-recent">
                    {recentRows(mine.rows, done, player).map(r => (
                      <li key={r.day}>
                        <span className="gx-recent-day">{prettyDay(r.day)}</span>
                        <Stars n={r.stars} />
                        <b>{r.total_over === 0 ? 'Matched' : `${signed(r.total_over)} min`}</b>
                      </li>
                    ))}
                  </ul>
                )}
            </article>
          </div>
        </div>
        {saveNote && <SaveNote status={saveNote.status} />}
      </section>
    </div>
  )
}

const Lock = () => (
  <svg className="gx-lock-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" /><rect x="3" y="7" width="10" height="7" rx="2" fill="currentColor" /></svg>
)
function Row({ r }) {
  return (
    <tr className={r.isMe ? 'is-me' : ''}>
      <th scope="row">{r.player}{r.isMe ? ' (you)' : ''}</th>
      <td>{r.band}</td>
      <td className="num">{r.qualified ? `${r.score}%` : 'Not qualified yet'}</td>
    </tr>
  )
}
function SaveNote({ status }) {
  const text = status === 'saved' ? 'Score saved to the weekly board.'
    : status === 'duplicate' ? 'Your score for today is already saved.'
    : status === 'rejected' ? "The scores table refused this result (it only accepts today's Daily). It is kept on this device."
    : status === 'missing' ? "Scores aren't being saved yet (the scores table isn't set up). Your result is kept on this device."
    : 'Couldn\'t save your score right now. It is kept on this device and will be retried.'
  return <p className={'gx-savenote' + (status === 'saved' || status === 'duplicate' ? '' : ' is-warn')} role="status">{text}</p>
}

// Database rows plus anything only stored on this device (not saved yet), newest first.
function recentRows(rows, done, player) {
  const byDay = new Map(rows.map(r => [r.day, r]))
  for (const [k, v] of Object.entries(done)) {
    const [day, name] = k.split('|')
    if (name === player.toLowerCase() && !byDay.has(day)) byDay.set(day, { day, total_over: v.totalOver, stars: v.stars })
  }
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, 7)
}
