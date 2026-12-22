// Stars, headlines and weekly leaderboard maths. "over" = player cost minus best-plan cost, in minutes.

export const STAR_LIMITS = [0.03, 0.10, 0.25] // 3 stars within 3%, 2 within 10%, 1 within 25%

export function starsFor(over, bestCost) {
  if (!(bestCost > 0)) return over <= 0 ? 3 : 0
  const pct = over / bestCost
  if (pct <= STAR_LIMITS[0]) return 3
  if (pct <= STAR_LIMITS[1]) return 2
  if (pct <= STAR_LIMITS[2]) return 1
  return 0
}

/**
 * Result of a planning round or a lesson.
 * kind: 'optimal' | 'best-found' (from the solver). A negative `over` is never hidden when kind is 'best-found'.
 * -> { over, stars, headline, referenceLabel, efficiency, beat, matched }
 */
export function scorePlan(playerCost, best) {
  const raw = Math.round(playerCost - best.cost)
  const over = best.kind === 'optimal' ? Math.max(0, raw) : raw
  const exact = best.kind === 'optimal'
  return {
    over, stars: starsFor(over, best.cost), referenceLabel: exact ? 'Best plan' : 'Best plan we found',
    headline: headline(over, exact), efficiency: playerCost > 0 ? Math.round(100 * Math.min(best.cost, playerCost) / playerCost) : 100,
    matched: over === 0, beat: over < 0,
  }
}

export function headline(over, exact = false, label = 'plan') {
  if (over < 0) return exact ? `Matched the best ${label}!` : `Beat our best ${label} by ${-over} min!`
  if (over === 0) return `Matched the best ${label}!`
  return `+${over} min over the best ${label}`
}
/**
 * Daily total = planning over + curveball over (minutes, lower is better); stars come from the whole day.
 * The curveball can add to the total but never subtract from it: re-ordering stops after the curveball cannot refund
 * planning mistakes. `curveOver` in the result is the charged part (never negative); `curveBonus` is the compliment
 * (minutes the player beat the best placement by), shown but not scored.
 */
export function scoreDaily(planOver, curveOver, planBestCost) {
  const charged = Math.max(0, curveOver)
  const total = planOver + charged
  return {
    planOver, curveOver: charged, curveBonus: Math.max(0, -curveOver), totalOver: total, stars: starsFor(total, planBestCost),
    headline: headline(total, false, 'day'),
  }
}
// ---- Daily percent score, weekly score and rank bands.
// A Daily is scored as percent over the best (reference) cost, capped at DAY_CAP_PCT; lower is better. Beating the reference counts as 0.
// Weekly score = average of a player's best 3 Dailies that week. Missing days cost nothing, so playing more can never hurt.
// A player needs WEEK_MIN_DAYS Dailies in the week to be listed as qualified. The week resets Tuesday 00:00 America/Denver.
export const DAY_CAP_PCT = 25
export const WEEK_BEST_N = 3
export const WEEK_MIN_DAYS = 2
const round1 = x => Math.round(x * 10) / 10
/** Percent over the best cost for one Daily, 0..25, one decimal. (totalOver minutes, bestCost minutes) */
export function dayPct(totalOver, bestCost) {
  const o = Number(totalOver), b = Number(bestCost)
  if (!Number.isFinite(o) || !(b > 0)) return o <= 0 ? 0 : DAY_CAP_PCT
  return round1(Math.min(DAY_CAP_PCT, Math.max(0, (o / b) * 100)))
}
/** Today's date in Mountain time as "YYYY-MM-DD" (the Daily seed). */
export function mountainDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** The Tuesday that starts the week containing `dateStr` ("YYYY-MM-DD"). */
export function weekStart(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const back = (dt.getUTCDay() + 5) % 7 // Tuesday = 2 -> 0
  dt.setUTCDate(dt.getUTCDate() - back)
  return dt.toISOString().slice(0, 10)
}

/**
 * Weekly score from a player's Daily percents this week: { score, days, qualified, counted }.
 * score = mean of the best 3 Dailies. With no pad for missing days a weak 3rd Daily would raise a 2-Daily average, so once a player has
 * 2 Dailies the score is the lower of the best-2 and best-3 means: playing another Daily can never make the score worse.
 * null with no Dailies; with 1 the score is that Daily (not yet qualified).
 */
export function weeklyScore(pcts) {
  const list = (pcts || []).map(Number).filter(Number.isFinite).map(p => Math.min(DAY_CAP_PCT, Math.max(0, p)))
  if (!list.length) return { score: null, days: 0, qualified: false, counted: 0 }
  const sorted = [...list].sort((a, b) => a - b)
  const mean = k => sorted.slice(0, k).reduce((a, b) => a + b, 0) / k
  let counted = Math.min(sorted.length, WEEK_BEST_N)
  if (sorted.length >= WEEK_MIN_DAYS) counted = [WEEK_MIN_DAYS, WEEK_BEST_N].filter(k => k <= sorted.length).reduce((bk, k) => (mean(k) < mean(bk) ? k : bk))
  return { score: round1(mean(counted)), days: list.length, qualified: list.length >= WEEK_MIN_DAYS, counted }
}
/** Compatibility: the old weekly pad no longer exists (missing days are free now). Kept so old imports still resolve. */
export const WEEK_PAD = 0
// ---- Rank bands: from the MEDIAN percent over best of the last 10 Dailies (bands, not numbers, are shown).
// Thresholds are starting values (game-designer R2: typical players sit near 10-15%); retune after two weeks of real data.
// A band also needs a minimum number of Dailies so one lucky day cannot award it. The highest band met wins.
export const RANK_WINDOW = 10
export const BANDS = [
  { name: 'Rookie', minDays: 0, maxMedian: Infinity },
  { name: 'Driver', minDays: 3, maxMedian: Infinity },        // 3 Dailies played
  { name: 'Dispatcher', minDays: 5, maxMedian: 15 },
  { name: 'Senior Dispatcher', minDays: 7, maxMedian: 8 },
  { name: 'Route Master', minDays: 10, maxMedian: 4 },
]
export function median(list) {
  const a = [...list].sort((x, y) => x - y)
  if (!a.length) return null
  const m = a.length >> 1
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2
}
/** Band from Daily percents, newest first (only the first RANK_WINDOW count): { band, index, median, days, next }. next = what the next band needs. */
export function rankBand(pctsNewestFirst) {
  const list = (pctsNewestFirst || []).map(Number).filter(Number.isFinite).slice(0, RANK_WINDOW).map(p => Math.min(DAY_CAP_PCT, Math.max(0, p)))
  const med = median(list)
  let index = 0
  BANDS.forEach((b, i) => { if (list.length >= b.minDays && med != null && med <= b.maxMedian) index = i })
  if (med == null) index = 0
  const nb = BANDS[index + 1]
  let next = null
  if (nb) {
    const needDays = Math.max(0, nb.minDays - list.length)
    next = { band: nb.name, needDays, maxMedian: Number.isFinite(nb.maxMedian) ? nb.maxMedian : null }
  }
  return { band: BANDS[index].name, index, median: med == null ? null : round1(med), days: list.length, next }
}
/** One plain sentence on how to reach the next band. */
export function nextBandLine(r) {
  if (!r.next) return 'You are at the top band. Keep your median low.'
  const parts = []
  if (r.next.needDays > 0) parts.push(`play ${r.next.needDays} more Daily${r.next.needDays === 1 ? '' : ' days'}`)
  if (r.next.maxMedian != null && (r.median == null || r.median > r.next.maxMedian)) parts.push(`get your typical day under ${r.next.maxMedian}% over best`)
  return parts.length ? `${r.next.band}: ${parts.join(' and ')}.` : `${r.next.band}: one more good Daily.`
}
