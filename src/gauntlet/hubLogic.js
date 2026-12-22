// Gauntlet hub logic: pure functions (no React, no network). The weekly board, lesson progress and name handling.
import { weeklyScore, rankBand, dayPct, weekStart, DAY_CAP_PCT } from './score.js'

/** Trim, collapse spaces, cap at 40 characters (the same limit the database enforces). */
export function normName(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)
}
export const sameName = (a, b) => normName(a).toLowerCase() === normName(b).toLowerCase() && normName(a) !== ''

/** Key that identifies a player the way the database does: lower case, all whitespace and zero-width characters removed. */
export const playerKey = s => String(s ?? '').replace(/[\s\u200B-\u200D\uFEFF]+/g, '').toLowerCase()
/** Percent over best for a saved row: the stored pct_over, else computed from total_over and best_cost (NaN when neither is usable). */
export function rowPct(r) {
  if (r?.pct_over != null && r.pct_over !== '' && Number.isFinite(Number(r.pct_over))) return Math.min(DAY_CAP_PCT, Math.max(0, Number(r.pct_over)))
  if (r?.total_over != null && r.total_over !== '' && Number(r.best_cost) > 0) return dayPct(Number(r.total_over), Number(r.best_cost))
  return NaN
}
/** Rows of the week that contains `today` (rows from loadRecentScores cover several weeks). */
export const weekRows = (rows, today) => (rows || []).filter(r => r.day >= weekStart(today) && r.day <= today)
/** Rank band for one player from rows (any player mix): last 10 Dailies by day, newest first -> rankBand(). */
export function bandOf(rows, player) {
  const k = playerKey(player)
  const mine = (rows || []).filter(r => playerKey(r.player) === k && Number.isFinite(rowPct(r)))
  const byDay = new Map()
  for (const r of mine) byDay.set(r.day, rowPct(r))        // one Daily per day
  const pcts = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(e => e[1])
  return rankBand(pcts)
}
/**
 * This week's board from gauntlet_scores rows ({ player, day, pct_over | total_over + best_cost }).
 * score = mean of a player's best 3 Dailies (percent over best, each capped at 25; lower is better); nobody is penalised for days not played.
 * Players with fewer than 2 Dailies are listed with qualified: false ("not qualified yet"). No rank numbers: rows are ordered qualified
 * first (low score first), then the rest by name. `history` (rows from the last weeks) gives each player's band; defaults to `rows`.
 * Returns { rows, top, me }: top is the first `limit`; me is the player's own row (null when they have none this week).
 */
export function buildBoard(rows, myName, limit = 30, history = rows) {
  const by = new Map()
  for (const r of rows || []) {
    const name = normName(r.player)
    const pct = rowPct(r)
    if (!name || !Number.isFinite(pct)) continue
    const k = playerKey(name)
    if (!by.has(k)) by.set(k, { player: name, pcts: [], days: new Set() })
    const e = by.get(k)
    if (r.day && e.days.has(r.day)) continue               // one Daily per player per day
    if (r.day) e.days.add(r.day)
    e.pcts.push(pct)
  }
  const list = [...by.values()].map(p => ({ player: p.player, ...weeklyScore(p.pcts), ...bandOf(history || rows, p.player) }))
  const key = p => p.toLowerCase()
  const byName = (a, b) => (key(a.player) < key(b.player) ? -1 : key(a.player) > key(b.player) ? 1 : 0)
  list.sort((a, b) => (b.qualified - a.qualified) || (a.qualified ? a.score - b.score || b.days - a.days : 0) || byName(a, b))
  list.forEach(r => { r.isMe = sameName(r.player, myName) })
  return { rows: list, top: list.slice(0, limit), me: list.find(r => r.isMe) || null }
}
/** Summary of the player's own week for the hub: { score, days, qualified, line }. */
export function myWeek(rows, player) {
  const k = playerKey(player)
  const days = new Map()
  for (const r of rows || []) if (playerKey(r.player) === k && Number.isFinite(rowPct(r))) days.set(r.day, rowPct(r))
  const w = weeklyScore([...days.values()])
  const line = w.days === 0 ? 'Play 2 Dailies this week to qualify.'
    : !w.qualified ? 'Play 1 more Daily to qualify for the weekly board.'
    : `${w.score}% over best this week (average of your best ${w.counted}).`
  return { ...w, line }
}
// ---- lesson progress: { "1": { stars: 3, seeds: ["12","77"] } } = best stars and the seeds passed so far.
// A lesson is passed when the run is within `pass` percent of the best plan; two passes on DIFFERENT seeds unlock the next lesson.
// Older saves stored just the best stars as a number: 2+ stars there counts as fully passed so nobody loses progress.
export const LESSON_COUNT = 8
export const PASSES_NEEDED = 2
export const DEFAULT_PASS_PCT = 10
/** @deprecated stars no longer unlock lessons; kept so old imports resolve. */
export const UNLOCK_STARS = 2
const entry = (progress, n) => {
  const v = progress?.[n]
  if (v && typeof v === 'object') return { stars: Math.max(0, Math.min(3, Number(v.stars) || 0)), seeds: Array.isArray(v.seeds) ? v.seeds.map(String) : [] }
  const st = Math.max(0, Math.min(3, Number(v) || 0))
  return { stars: st, seeds: st >= 2 ? ['legacy-1', 'legacy-2'] : [] }
}
export const lessonStars = (progress, n) => entry(progress, n).stars
export const lessonPasses = (progress, n) => Math.min(PASSES_NEEDED, new Set(entry(progress, n).seeds).size)
export const lessonDone = (progress, n) => lessonPasses(progress, n) >= PASSES_NEEDED
export const isUnlocked = (progress, n) => n === 1 || lessonDone(progress, n - 1)
/** Did a run pass? over = minutes over the best plan, pass = allowed percent (default 10 until the lesson says otherwise). */
export function lessonPassed(over, bestCost, pass) {
  const limit = Number.isFinite(Number(pass)) && Number(pass) >= 0 && pass !== null && pass !== '' ? Number(pass) : DEFAULT_PASS_PCT
  const o = Number(over), b = Number(bestCost)
  if (!Number.isFinite(o)) return false
  if (!(b > 0)) return o <= 0
  return (o / b) * 100 <= limit
}
/**
 * Record a lesson run. Keeps the best stars; when opts = { seed, over, bestCost, pass } passes, the seed is added once.
 * Returns a new object. Without opts only the stars are recorded.
 */
export function recordLesson(progress, n, stars, opts) {
  const cur = entry(progress, n)
  const s = Math.max(0, Math.min(3, Math.round(Number(stars) || 0)))
  const seeds = [...cur.seeds]
  if (opts && opts.seed != null && lessonPassed(opts.over, opts.bestCost, opts.pass) && !seeds.includes(String(opts.seed))) seeds.push(String(opts.seed))
  return { ...(progress || {}), [n]: { stars: Math.max(cur.stars, s), seeds } }
}
// ---- saving: row for the database, error classes, unsent scores kept on the device
const skillList = a => [...new Set((a || []).map(x => String(x).toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24)).filter(Boolean))].slice(0, 8)
/** Database row for a finished Daily (s: planOver, curveOver, totalOver, stars, planCost, bestCost, day, plan, skills, overtime, dumps). */
export function buildScoreRow(player, s) {
  const total = Math.round(s.totalOver)
  const row = {
    player: normName(player), mode: 'daily', day: s.day,
    plan_over: Math.round(s.planOver), curve_over: Math.round(s.curveOver), total_over: total,
    pct_over: dayPct(total, s.bestCost),
    stars: s.stars, plan_cost: Math.round(s.planCost), best_cost: Math.round(s.bestCost),
    overtime_min: Math.max(0, Math.round(s.overtime || 0)), dump_count: Math.max(0, Math.round(s.dumps || 0)),
    skills: skillList(s.skills),
  }
  if (s.plan && typeof s.plan === 'object') row.plan = s.plan
  return row
}
/** 'saved' | 'duplicate' | 'missing' (table or view not created: 404) | 'rejected' (the database refused the row: do not retry) | 'error' (retry later). */
export function classifySaveError(error) {
  if (!error) return 'saved'
  const code = String(error.code || ''), msg = String(error.message || ''), status = Number(error.status || 0)
  if (code === '23505' || /duplicate key|unique/i.test(msg)) return 'duplicate'
  if (status === 404 || code === 'PGRST205' || code === '42P01' || /relation .* does not exist|could not find the table|schema cache/i.test(msg)) return 'missing'
  if (code === '23514' || code === '42501' || code === '54000' || status === 400 || status === 401 || status === 403 || /row-level security|violates check|permission denied/i.test(msg)) return 'rejected'
  return 'error'
}
/** Unsent Dailies kept on this device: [{ key, rec }] (rec.saved === false and not refused by the database). */
export function pendingScores(done) {
  return Object.entries(done || {}).filter(([, v]) => v && v.saved === false && !v.rejected).map(([key, rec]) => ({ key, rec }))
}
/** Keep the device record small (last 14 days) but never drop a score that has not been saved. */
export function pruneDone(map) {
  const keep = new Set(Object.keys(map).sort().slice(-14))
  return Object.fromEntries(Object.entries(map).filter(([k, v]) => keep.has(k) || (v && v.saved === false && !v.rejected)))
}
export function safeParse(text, fallback) {
  try { const v = JSON.parse(text); return v ?? fallback } catch { return fallback }
}
