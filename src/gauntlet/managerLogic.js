// Manager view of the Gauntlet (pure, no React, no network): per-player skills and habits, assigned challenges, weekly digest text.
// Names in made-up examples only. Rule: names appear only in positive lines; "habits to work on" are team-level.
import { weekStart, median } from './score.js'
import { LESSON_TITLES } from './generate.js'
import { playerKey, normName, rowPct } from './hubLogic.js'
export const MAX_NOTE = 140
/** Lesson -> the skill it trains (coach skill tags, see coach.js SKILLS). */
export const LESSON_SKILL = { 1: 'cluster', 2: 'order', 3: 'window', 4: 'dump-timing', 5: 'far-city', 6: 'truck-load', 7: 'curveball', 8: 'far-city' }
/** Coach skill tag -> the lesson to practice. */
export const SKILL_LESSON = { cluster: 1, order: 2, window: 3, 'dump-timing': 4, 'far-city': 5, 'truck-load': 6, curveball: 7, overtime: 2 }
export const SKILL_LABEL = {
  cluster: 'jobs spread across trucks', order: 'order of stops', window: 'time windows', 'dump-timing': 'extra dump trips',
  'truck-load': 'big loads', overtime: 'running past 6 pm', 'far-city': 'far-city trips', curveball: 'the curveball',
}
export const skillLabel = s => SKILL_LABEL[s] || String(s)
export const lessonTitle = n => LESSON_TITLES[n]?.title || `Lesson ${n}`
export const RECURRING_MIN = 3
export const RECURRING_OF = 5

/** Normalised score rows (newest first) for one player. */
function mineOf(rows, key) {
  const byDay = new Map()
  for (const r of rows || []) if (playerKey(r.player) === key && r.day) byDay.set(r.day, r)
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? 1 : -1))
}
const asList = v => (Array.isArray(v) ? v : [])
/** One recurring habit: the skill tag found in at least 3 of the last 5 runs (the most frequent; ties by name). */
export function recurringHabit(runs) {
  const last = runs.slice(0, RECURRING_OF)
  if (last.length < RECURRING_MIN) return null
  const n = {}
  for (const r of last) for (const s of new Set(asList(r.skills))) n[s] = (n[s] || 0) + 1
  const top = Object.entries(n).filter(([, c]) => c >= RECURRING_MIN).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]
  return top ? { skill: top[0], count: top[1], of: last.length } : null
}
/**
 * Mastered lessons: passed on two different seeds. lessonRows: { player, lesson, seed, passed, stars, created_at }.
 * Returns { [lesson]: { seeds: n, mastered, stars } }.
 */
export function lessonStatus(lessonRows, key) {
  const out = {}
  for (const r of lessonRows || []) {
    if (playerKey(r.player) !== key) continue
    const n = Number(r.lesson)
    const e = out[n] || (out[n] = { seeds: new Set(), stars: 0, mastered: false })
    if (r.passed) e.seeds.add(String(r.seed))
    e.stars = Math.max(e.stars, Number(r.stars) || 0)
  }
  return Object.fromEntries(Object.entries(out).map(([n, e]) => [n, { seeds: e.seeds.size, stars: e.stars, mastered: e.seeds.size >= 2 }]))
}
/**
 * Per-player rows for the coach view. Sorted by name (never by score).
 * Each: { player, key, daysThisWeek, spark: [pct oldest..newest, max 5], habit, mastered: [lesson numbers], suggest: lesson|null, runs }.
 */
export function playerRows(scoreRows, lessonRows, today) {
  const keys = new Map()
  for (const r of [...(scoreRows || []), ...(lessonRows || [])]) {
    const name = normName(r.player)
    if (name && !keys.has(playerKey(name))) keys.set(playerKey(name), name)
  }
  const ws = weekStart(today)
  const rows = [...keys].map(([key, player]) => {
    const runs = mineOf(scoreRows, key)
    const habit = recurringHabit(runs)
    const ls = lessonStatus(lessonRows, key)
    const mastered = Object.keys(ls).map(Number).filter(n => ls[n].mastered).sort((a, b) => a - b)
    return {
      player, key, runs: runs.length,
      daysThisWeek: runs.filter(r => r.day >= ws && r.day <= today).length,
      spark: runs.slice(0, 5).map(rowPct).filter(Number.isFinite).reverse(),
      habit, mastered, suggest: habit ? SKILL_LESSON[habit.skill] || null : null,
    }
  })
  return rows.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
}
/** Team-level: most common skill tag over this week's runs, and the counts. { skill, runs, played, weekRuns } */
export function teamHabit(scoreRows, today) {
  const ws = weekStart(today)
  const week = (scoreRows || []).filter(r => r.day >= ws && r.day <= today)
  const n = {}
  for (const r of week) for (const s of new Set(asList(r.skills))) n[s] = (n[s] || 0) + 1
  const top = Object.entries(n).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]
  return { skill: top ? top[0] : null, runs: top ? top[1] : 0, played: new Set(week.map(r => playerKey(r.player))).size, weekRuns: week.length }
}
/** Players whose last 3 runs beat their 3 before by at least 3 points (percent over best). Needs 6 runs. */
export function mostImproved(scoreRows, today) {
  const keys = new Set((scoreRows || []).map(r => playerKey(r.player)))
  let best = null
  for (const key of keys) {
    const runs = mineOf(scoreRows, key).map(rowPct).filter(Number.isFinite)
    if (runs.length < 6) continue
    const recent = median(runs.slice(0, 3)), before = median(runs.slice(3, 6))
    const gain = before - recent
    if (gain >= 3 && (!best || gain > best.gain)) best = { key, gain: Math.round(gain * 10) / 10 }
  }
  if (!best) return null
  const row = (scoreRows || []).find(r => playerKey(r.player) === best.key)
  return { player: normName(row.player), gain: best.gain }
}
/** The best Daily of the week (lowest total over best), with its player. Null when nobody played. */
export function weekBest(scoreRows, today) {
  const ws = weekStart(today)
  const week = (scoreRows || []).filter(r => r.day >= ws && r.day <= today && Number.isFinite(Number(r.total_over)))
  if (!week.length) return null
  const b = week.reduce((m, r) => (Number(r.total_over) < Number(m.total_over) ? r : m))
  return { player: normName(b.player), over: Number(b.total_over), day: b.day }
}
const dayLabel = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
/** The digest text for the team chat. Names only in positive lines. */
export function weeklyDigest({ today, scoreRows, rosterSize = 0 }) {
  const ws = weekStart(today), th = teamHabit(scoreRows, today), best = weekBest(scoreRows, today), imp = mostImproved(scoreRows, today)
  const lines = [`Gauntlet week of ${dayLabel(ws)}`]
  lines.push(rosterSize > 0 ? `Played: ${th.played} of ${rosterSize}` : `Played: ${th.played} people, ${th.weekRuns} Dailies`)
  if (best) lines.push(`Best day: ${best.player}, ${best.over <= 0 ? (best.over === 0 ? 'matched our best plan' : `beat our best plan by ${-best.over} min`) : `${best.over} min over best`} (${dayLabel(best.day)})`)
  if (imp) lines.push(`Most improved: ${imp.player} (${imp.gain} points better over the last 3 runs)`)
  if (th.skill) {
    lines.push(`Team habit to work on: ${skillLabel(th.skill)} (${th.runs} runs)`)
    const n = SKILL_LESSON[th.skill]
    if (n) lines.push(`Focus next week: Lesson ${n}, ${lessonTitle(n)}`)
  } else if (th.weekRuns === 0) lines.push('No Dailies yet this week.')
  return lines.join('\n')
}
// ---- assigned challenges ----
/** Does this assignment apply to the player? target_type 'everyone' or 'person' (target = player key). */
export const appliesTo = (a, player) => !!a && !a.archived_at && (a.target_type === 'everyone' || (a.target_type === 'person' && playerKey(a.target) === playerKey(player)))
/** Operator card text: "Coach picked: Lesson 3 (Time windows). Do it by Sunday." */
export function assignmentText(a) {
  const what = a.kind === 'lesson' ? `Lesson ${a.lesson} (${lessonTitle(a.lesson)})` : 'play the Daily'
  const by = a.due ? ` Do it by ${new Date(`${a.due}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })}.` : ''
  return `Coach picked: ${what}.${by}`
}
/** Has this player done it? Lessons: a passing run after the assignment was made. Daily: a Daily on or after that day. */
export function assignmentDone(a, player, { lessonRows = [], scoreRows = [] } = {}) {
  const k = playerKey(player), since = String(a.created_at || '').slice(0, 10)
  if (a.kind === 'lesson') return lessonRows.some(r => playerKey(r.player) === k && Number(r.lesson) === Number(a.lesson) && r.passed && String(r.created_at || '').slice(0, 10) >= since)
  return scoreRows.some(r => playerKey(r.player) === k && r.day >= since)
}
/** Validate the assign form. Returns an error text or '' when fine. */
export function assignError(f) {
  if (f.kind !== 'lesson' && f.kind !== 'daily') return 'Pick what to practice.'
  if (f.kind === 'lesson' && !(LESSON_TITLES[Number(f.lesson)])) return 'Pick a lesson.'
  if (f.target_type !== 'everyone' && f.target_type !== 'person') return 'Pick who it is for.'
  if (f.target_type === 'person' && !normName(f.target)) return 'Pick a person.'
  if (String(f.note || '').length > MAX_NOTE) return `Keep the note under ${MAX_NOTE} characters.`
  return ''
}
/** 'missing' (SQL not run), 'nokey' (code not set), 'forbidden' (wrong code), 'error'. */
export function classifyManagerError(error) {
  if (!error) return 'ok'
  const code = String(error.code || ''), msg = String(error.message || ''), status = Number(error.status || 0)
  if (/gauntlet manager code not set/i.test(msg)) return 'nokey'
  if (code === '42501' || /forbidden|wrong code/i.test(msg)) return 'forbidden'
  if (status === 404 || code === 'PGRST202' || code === 'PGRST205' || code === '42883' || code === '42P01' || /could not find the function|schema cache|does not exist/i.test(msg)) return 'missing'
  return 'error'
}
/** Tiny sparkline as SVG points ("x,y x,y"): values are percent over best (lower is better, so lower is drawn higher). */
export function sparkPoints(values, w = 70, h = 22) {
  if (!values.length) return ''
  const hi = Math.max(25, ...values), lo = 0
  return values.map((v, i) => `${values.length === 1 ? w / 2 : Math.round(i * w / (values.length - 1) * 10) / 10},${Math.round((2 + (h - 4) * (v - lo) / (hi - lo)) * 10) / 10}`).join(' ')
}
