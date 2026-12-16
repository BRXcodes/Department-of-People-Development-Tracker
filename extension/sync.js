// Pure helpers shared by the content script and the tests. No browser APIs here.
// eslint-disable-next-line no-unused-vars
var TMSync = (function () {
  // Bump when the fields change: the extension then re-pulls everything, history included.
  const SYNC_VERSION = 2
  const FIELDS_TO_KEEP = [
    'serviceResourceId', 'firstName', 'lastName', 'title', 'roleCode', 'rank',
    'jobCount', 'residentialJobCount', 'revenue', 'residentialRevenue', 'revenuePerHour', 'resAjs', 'resAjsPercentage',
    'truckPlus', 'oneSixthOrLess', 'googleReviews', 'nps', 'npsResponseCount', 'npsPromoterCount', 'npsDetractorCount',
    'npsReturnRate', 'onsiteCancellations', 'metricRanks',
  ]
  // Anything not listed is dropped.

  function pad(n) { return String(n).padStart(2, '0') }
  function dayStr(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }

  // this_month = month-to-date as of today. last_month = as of the last day of last month.
  function periods(now = new Date()) {
    const lastDayPrev = new Date(now.getFullYear(), now.getMonth(), 0)
    return [
      { period: 'this_month', date: dayStr(now) },
      { period: 'last_month', date: dayStr(lastDayPrev) },
    ]
  }

  // Month-end dates for the completed months before last month: e.g. on Dec 15 with n=6,
  // Oct 31, Sep 30, Aug 31, Jul 31, Jun 30, May 31. Saved as 'last_month' rows, one per month.
  function backfillPeriods(now = new Date(), n = 6) {
    const out = []
    for (let k = 2; k < 2 + n; k++) {
      const end = new Date(now.getFullYear(), now.getMonth() - k + 1, 0)
      out.push({ period: 'last_month', date: dayStr(end) })
    }
    return out
  }

  function strip(entries) {
    if (!Array.isArray(entries)) return []
    return entries.map(e => {
      const out = {}
      for (const k of FIELDS_TO_KEEP) if (e[k] !== undefined) out[k] = e[k]
      return out
    })
  }

  // Sync at most once per this many minutes.
  const MIN_INTERVAL_MIN = 60
  function due(lastSyncIso, now = Date.now()) {
    if (!lastSyncIso) return true
    const t = Date.parse(lastSyncIso)
    return isNaN(t) || now - t >= MIN_INTERVAL_MIN * 60000
  }

  return { periods, backfillPeriods, strip, due, MIN_INTERVAL_MIN, FIELDS_TO_KEEP, SYNC_VERSION }
})()

if (typeof module !== 'undefined') module.exports = TMSync
