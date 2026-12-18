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
// ---- weekly leaderboard: average of each player's best 3 Daily totals this week (missing days count as +60), week resets Tuesday 00:00 Mountain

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

/** A day a player has not played counts as this many minutes over in the weekly score, so playing more never hurts. */
export const WEEK_PAD = 60
/** { score, days } from a player's Daily totals this week: mean of the best 3, with missing days counted as WEEK_PAD (null if none). */
export function weeklyScore(totals) {
  if (!totals.length) return { score: null, days: 0 }
  const best = [...totals].sort((a, b) => a - b).slice(0, 3)
  while (best.length < 3) best.push(WEEK_PAD)
  return { score: Math.round((best.reduce((a, b) => a + b, 0) / best.length) * 10) / 10, days: totals.length }
}
