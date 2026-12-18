import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { daily, practice, lesson, mountainDate, SCENARIO_VERSION, LESSON_TITLES } from '../../gauntlet/index.js'
import {
  normName, sameName, buildBoard, lessonStars, isUnlocked, recordLesson, safeParse, LESSON_COUNT, UNLOCK_STARS,
} from '../../gauntlet/hubLogic.js'
import { loadRoster, saveDailyScore, loadWeekScores, loadMyResults } from '../../gauntletData.js'
import Play from './Play.jsx'
import { signed } from './gxShared.js'
import './Gauntlet.css'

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

  // Build today's Daily after first paint (about 200 ms), cached per date on this device.
  useEffect(() => {
    const cached = read(K_DAILY, null)
    if (cached?.day === today && cached.v === SCENARIO_VERSION && cached.scenario && cached.best) {
      setDayState({ status: 'ready', day: today, scenario: cached.scenario, best: cached.best })
      return
    }
    setDayState({ status: 'building' })
    const t = setTimeout(() => {
      try {
        const { scenario, best } = daily(today)
        write(K_DAILY, { v: SCENARIO_VERSION, day: today, scenario, best })
        setDayState({ status: 'ready', day: today, scenario, best })
      } catch (e) {
        console.warn('Gauntlet: could not build the Daily', e)
        setDayState({ status: 'error' })
      }
    }, 30)
    return () => clearTimeout(t)
  }, [today])

  const refreshWeek = useCallback(() => {
    const day = mountainDate()
    loadWeekScores(day).then(r => setWeek({ loading: false, ...r }))
  }, [])
  useEffect(() => { if (!play) refreshWeek() }, [play, refreshWeek])
  useEffect(() => {
    if (!player || play) return
    let alive = true
    loadMyResults(player).then(r => { if (alive) setMine({ rows: r.rows, loaded: true }) })
    return () => { alive = false }
  }, [player, play, week])

  const pickPlayer = name => {
    setPlayer(name); setPicking(false)
    try { localStorage.setItem(K_PLAYER, name) } catch { /* ignore */ }
  }

  // ---- saving the Daily (once; a retry later is safe because the database refuses a second row)
  const persist = useCallback(async (name, s) => {
    const key = doneKey(s.day, name)
    if (savingRef.current.has(key)) return
    savingRef.current.add(key)
    const r = await saveDailyScore(name, s)
    savingRef.current.delete(key)
    setSaveNote({ status: r.status })
    if (r.status === 'saved' || r.status === 'duplicate') {
      setDone(d => { const n = { ...d, [key]: { ...(d[key] || s), saved: true } }; write(K_DONE, n); return n })
      refreshWeek()
    }
  }, [refreshWeek])

  // Retry a result that couldn't be saved earlier (offline).
  useEffect(() => {
    if (!player || play) return
    for (const [k, v] of Object.entries(done)) {
      if (v && v.saved === false && k.endsWith(`|${player.toLowerCase()}`)) persist(player, { ...v, day: k.split('|')[0] })
    }
  }, [player, play]) // eslint-disable-line react-hooks/exhaustive-deps

  const onFinish = s => {
    const p = playRef.current
    if (!p) return
    if (s.kind === 'lesson') {
      setProgress(prev => {
        const next = recordLesson(prev, s.lessonN, s.stars)
        write(K_LESSONS, next)
        if (s.stars >= UNLOCK_STARS && s.lessonN < LESSON_COUNT && !isUnlocked(prev, s.lessonN + 1)) {
          setNotice(`Lesson ${s.lessonN + 1} unlocked: ${LESSON_TITLES[s.lessonN + 1].title}.`)
        }
        return next
      })
      return
    }
    if (s.kind === 'daily' && p.scored && s.day) {
      const rec = { day: s.day, planOver: s.planOver, curveOver: s.curveOver, totalOver: s.totalOver, stars: s.stars, planCost: s.planCost, bestCost: s.bestCost, saved: false }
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
        <Play key={play.key} scenario={play.scenario} best={play.best} mode={play.mode} onFinish={onFinish} onExit={exitPlay} onPlanLocked={play.scored ? markStarted : undefined} />
        {saveNote && <SaveNote status={saveNote.status} />}
      </div>
    )
  }

  const my = myToday()
  const board = buildBoard(week.rows, player)
  const ready = dayState.status === 'ready'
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

        <div className="gx-hubgrid">
          <div className="gx-col">
            <article className="gx-card gx-daily" aria-labelledby="gx-daily-h">
              <p className="gx-eyebrow">Daily Day · {prettyDay(today)}</p>
              <h3 id="gx-daily-h">Today's day</h3>
              {dayState.status === 'building' && <p className="gx-building" role="status"><span className="gx-spin" aria-hidden="true" />Building today's day...</p>}
              {dayState.status === 'error' && <p className="gx-empty" role="alert">Couldn't build today's day. Reload the page to try again.</p>}
              {ready && (
                <div className="gx-facts">
                  <span>{sc.teams.length} trucks</span><span>{sc.jobs.length} jobs</span><span>+ a curveball</span>
                </div>
              )}
              {my ? (
                <div className="gx-played">
                  <Stars n={my.stars} />
                  <p><b>Played today: {my.totalOver === 0 ? 'matched the best day' : `${signed(my.totalOver)} min`}</b>{my.totalOver > 0 ? ' over the best day.' : my.totalOver < 0 ? ' vs the best day.' : '.'}</p>
                  {my.saved === false && <p className="gx-empty">Saving your score...</p>}
                </div>
              ) : startedToday() ? <p className="gx-sub">You locked in today's day but didn't finish, so it can't be scored again. Replays are practice.</p>
                : <p className="gx-sub">Same day for everyone. Your first run counts once you lock in. Plan for about 5 to 10 minutes.</p>}
              <div className="gx-actions">
                <button type="button" className="gx-btn gx-btn--primary gx-btn--big" disabled={!ready || week.loading} onClick={startDaily}>
                  {my || startedToday() ? 'Practice today again' : 'Play today\'s day'}
                </button>
              </div>
              {my && <p className="gx-empty">Another run is practice and isn't saved.</p>}
            </article>

            <article className="gx-card" aria-labelledby="gx-train-h">
              <h3 id="gx-train-h">Training</h3>
              <p className="gx-sub">Short lessons, one idea each. Two stars unlocks the next.</p>
              <ol className="gx-lessons">
                {[1, 2, 3, 4].map(n => {
                  const open = isUnlocked(progress, n)
                  const st = lessonStars(progress, n)
                  const info = LESSON_TITLES[n]
                  return (
                    <li key={n}>
                      <button type="button" className={'gx-lesson' + (open ? '' : ' is-locked')} disabled={!open || building}
                        onClick={() => startLesson(n)} aria-label={`Lesson ${n}: ${info.title}. ${open ? `${st} of 3 stars` : `Locked. Get ${UNLOCK_STARS} stars on lesson ${n - 1}`}`}>
                        <span className="gx-lesson-n" aria-hidden="true">{open ? n : '🔒'}</span>
                        <span className="gx-lesson-t"><b>{info.title}</b><small>{open ? (st ? 'Replay to improve' : 'New') : `Get ${UNLOCK_STARS} stars on lesson ${n - 1}`}</small></span>
                        {open && <Stars n={st} />}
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
              <p className="gx-sub">Average of each player's best 3 Dailies. Days you have not played count as +60 min, so playing more never hurts. Lower is better. New week every Tuesday at midnight (Mountain). Names are on the honor system.</p>
              {week.loading ? <p className="gx-empty" role="status">Loading the board...</p>
                : week.missingTable ? <p className="gx-empty">Scores aren't being saved yet. The game works, but nothing is recorded until the table is set up.</p>
                : week.error ? <p className="gx-empty">Couldn't load the board right now.</p>
                : board.rows.length === 0 ? <p className="gx-empty">No Daily scores yet this week. Be the first.</p>
                : (
                  <div className="gx-tablewrap">
                    <table className="gx-board-table">
                      <thead><tr><th scope="col">#</th><th scope="col">Player</th><th scope="col" className="num">Avg min over</th><th scope="col" className="num">Days</th></tr></thead>
                      <tbody>
                        {board.top.map(r => <Row key={r.player} r={r} />)}
                        {board.me && !board.top.includes(board.me) && (
                          <>
                            <tr className="gx-gap" aria-hidden="true"><td colSpan="4">...</td></tr>
                            <Row r={board.me} />
                          </>
                        )}
                      </tbody>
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

function Row({ r }) {
  return (
    <tr className={r.isMe ? 'is-me' : ''}>
      <td>{r.rank}</td>
      <th scope="row">{r.player}{r.isMe ? ' (you)' : ''}</th>
      <td className="num">{signed(r.score)}</td>
      <td className="num">{r.days}</td>
    </tr>
  )
}

function SaveNote({ status }) {
  const text = status === 'saved' ? 'Score saved to the weekly board.'
    : status === 'duplicate' ? 'Your score for today is already saved.'
    : status === 'missing' ? "Scores aren't being saved yet (the scores table isn't set up). Your result is kept on this device."
    : 'Couldn\'t save your score right now. It is kept on this device and will be retried.'
  return <p className={'gx-savenote' + (status === 'saved' || status === 'duplicate' ? '' : ' is-warn')} role="status">{text}</p>
}

// Keep the device record small: the last 14 days.
function pruneDone(map) {
  const keys = Object.keys(map).sort().slice(-14)
  return Object.fromEntries(keys.map(k => [k, map[k]]))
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
