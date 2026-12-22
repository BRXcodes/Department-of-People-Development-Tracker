// AJS Coach: one lever per person under the res AJS standard. Pure, manager-only data.
import { denverWall } from './dates.js'
import { RES_AJS_STANDARD, discountSummary, priceBucketIndex } from './hqLogic.js'

export const MIN_RES_JOBS = 5 // same floor as pdLogic.js MIN_RES_JOBS (kept here so this file has no extra imports)
// Starting thresholds. Tune here.
export const AJS_COACH = {
  crewDiscountJobShare: 0.30,  // crew discounts on this share of jobs
  crewDiscountDollarShare: 0.08, // or crew discounts total this share of list price
  oneSixthPointsOver: 0.10,    // 1/6-or-less share this far above the team median (10 points)
  truckPlusPointsUnder: 0.03,  // Truck+ share this far below the team median (3 points)
  minBandShare: 0.5,           // more than this share of jobs at Min or 1/8
  followUpDays: 14,            // matches COOLDOWN_DAYS in pdLogic.js
}
const pct = x => `${Math.round(x * 100)}%`
const usd = n => `$${Math.round(n).toLocaleString('en-US')}`
const median = v => {
  const a = v.filter(x => typeof x === 'number').sort((x, y) => x - y)
  if (!a.length) return null
  const m = a.length >> 1
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2
}

// rows = leaderRow() output for the month. Team res AJS weighted by res jobs.
export function teamAjs(rows) {
  const r = rows.filter(x => x.resJobs > 0 && x.resAjs != null)
  const jobs = r.reduce((s, x) => s + x.resJobs, 0)
  return {
    ajs: jobs ? r.reduce((s, x) => s + x.resAjs * x.resJobs, 0) / jobs : null,
    resJobs: jobs, counted: r.length, above: r.filter(x => x.aboveStandard).length,
  }
}
// "Down $41 from last month" style sentence. prev may be null.
export function teamAjsLine(cur, prev, prevLabel = 'last month') {
  if (cur.ajs == null) return 'No res AJS yet this month'
  const gap = RES_AJS_STANDARD - cur.ajs
  const base = gap > 0 ? `Team res AJS ${usd(cur.ajs)}, ${usd(gap)} under ${usd(RES_AJS_STANDARD)}` : `Team res AJS ${usd(cur.ajs)}, at or above ${usd(RES_AJS_STANDARD)}`
  if (prev?.ajs == null) return base
  const d = Math.round(cur.ajs - prev.ajs)
  if (d === 0) return `${base}. Same as ${prevLabel}`
  return `${base}. ${d > 0 ? 'Up' : 'Down'} ${usd(Math.abs(d))} from ${prevLabel}`
}
// Team medians for the share metrics, over people with enough jobs.
export function teamShares(rows) {
  const r = rows.filter(x => x.resJobs >= MIN_RES_JOBS)
  return { oneSixth: median(r.map(x => x.oneSixth)), truckPlus: median(r.map(x => x.truckPlus)) }
}
/**
 * One lever for one person, or null if they are not eligible.
 * row: leaderRow; team: teamShares(); prices: [{ list, crewOff, known }] from this month's route_days (or [] / null).
 * Returns { key, text, jobs } where jobs = the res job count the numbers come from.
 */
export function personLever(row, team, prices, cfg = AJS_COACH) {
  if (!row || row.resJobs < MIN_RES_JOBS || row.resAjs == null || row.resAjs >= RES_AJS_STANDARD) return null
  const jobs = row.resJobs
  const from = n => `from this month's data, ${n} jobs`
  const p = Array.isArray(prices) ? prices : []
  if (p.length >= MIN_RES_JOBS) {
    const ds = discountSummary(p)
    if (ds.known && ds.crew.count > 0) {
      const listTotal = p.filter(j => j.known).reduce((s, j) => s + j.list, 0)
      const known = p.filter(j => j.known).length
      if (ds.crew.count / known >= cfg.crewDiscountJobShare || (listTotal && ds.crew.total / listTotal >= cfg.crewDiscountDollarShare)) {
        return { key: 'discounts', jobs, text: `Gave ${usd(ds.crew.total)} off on ${ds.crew.count} of ${known} jobs. Practice holding the price (${from(known)})` }
      }
    }
  }
  if (team?.oneSixth != null && row.oneSixth != null && row.oneSixth - team.oneSixth >= cfg.oneSixthPointsOver) {
    return { key: 'onesixth', jobs, text: `${pct(row.oneSixth)} of jobs are 1/6 or less (team: ${pct(team.oneSixth)}) (${from(jobs)})` }
  }
  if (team?.truckPlus != null && row.truckPlus != null && team.truckPlus - row.truckPlus >= cfg.truckPlusPointsUnder) {
    return { key: 'truckplus', jobs, text: `Truck+ on ${pct(row.truckPlus)} of jobs (team: ${pct(team.truckPlus)}). Ask about the full truck on every walk-through (${from(jobs)})` }
  }
  if (p.length >= MIN_RES_JOBS) {
    const low = p.filter(j => { const i = priceBucketIndex(j.list); return i !== null && i <= 1 }).length
    if (low / p.length > cfg.minBandShare) {
      return { key: 'minbands', jobs, text: `Most jobs closed at the minimum bands: ${low} of ${p.length} at $${317} or less (${from(p.length)})` }
    }
  }
  return { key: 'none', jobs, text: `No single lever stands out. Ride along (${from(jobs)})` }
}
// Prefill for the existing 1-on-1 modal.
export function coachDraft(name, lever, today = denverWall()) {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + AJS_COACH.followUpDays)
  const followUp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return { title: `AJS: ${lever.text.split(' (')[0]}`.slice(0, 120), action: lever.text.split(' (')[0], followUp, trigger: 'ajs_lever' }
}
