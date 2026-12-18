// Gauntlet hub logic: pure functions (no React, no network). The weekly board, lesson progress and name handling.
import { weeklyScore } from './score.js'

/** Trim, collapse spaces, cap at 40 characters (the same limit the database enforces). */
export function normName(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)
}
export const sameName = (a, b) => normName(a).toLowerCase() === normName(b).toLowerCase() && normName(a) !== ''

/**
 * This week's board from gauntlet_scores rows ({ player, total_over, day }):
 * each player's score is the mean of their best 3 Daily totals (lower is better; days not played count as +60 min), plus days played.
 * Players are matched ignoring case. Returns { rows, top, me } where rows are ranked, top is the first `limit`,
 * and me is the player's own row (null if they have no score this week), so the UI can show "top 10 + you".
 */
export function buildBoard(rows, myName, limit = 10) {
  const by = new Map()
  for (const r of rows || []) {
    const name = normName(r.player)
    const t = r.total_over == null || r.total_over === '' ? NaN : Number(r.total_over)
    if (!name || !Number.isFinite(t)) continue
    const k = name.toLowerCase()
    if (!by.has(k)) by.set(k, { player: name, totals: [] })
    by.get(k).totals.push(t)
  }
  const list = [...by.values()].map(p => ({ player: p.player, ...weeklyScore(p.totals) }))
  // total, then more days played, then name (code-point order, so the board is the same on every device)
  const key = p => p.toLowerCase()
  list.sort((a, b) => a.score - b.score || b.days - a.days || (key(a.player) < key(b.player) ? -1 : key(a.player) > key(b.player) ? 1 : 0))
  let rank = 0
  list.forEach((r, i) => {
    if (i === 0 || r.score !== list[i - 1].score || r.days !== list[i - 1].days) rank = i + 1
    r.rank = rank
    r.isMe = sameName(r.player, myName)
  })
  return { rows: list, top: list.slice(0, limit), me: list.find(r => r.isMe) || null }
}

// ---- lesson progress: { "1": 3, "2": 1 } = best stars per lesson
export const LESSON_COUNT = 4
export const UNLOCK_STARS = 2
export const lessonStars = (progress, n) => Math.max(0, Math.min(3, Number(progress?.[n]) || 0))
export const isUnlocked = (progress, n) => n === 1 || lessonStars(progress, n - 1) >= UNLOCK_STARS
/** Keep the best stars per lesson. Returns a new object. */
export function recordLesson(progress, n, stars) {
  const s = Math.max(0, Math.min(3, Math.round(Number(stars) || 0)))
  return { ...(progress || {}), [n]: Math.max(lessonStars(progress, n), s) }
}

export function safeParse(text, fallback) {
  try { const v = JSON.parse(text); return v ?? fallback } catch { return fallback }
}
