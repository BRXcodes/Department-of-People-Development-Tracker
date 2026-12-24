// Pure helpers shared by the content script and the tests. No browser APIs here.
// eslint-disable-next-line no-unused-vars
var TMSync = (function () {
  // Bump when the fields change: the extension then re-pulls everything, history included.
  const SYNC_VERSION = 5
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

  // ---------- routes (per-job clipboard prices) ----------
  // First time: every day from the 1st of last month to today. After that: today and the
  // ROUTE_LOOKBACK days before it, so late edits (completed after the fact) get picked up.
  const ROUTE_LOOKBACK = 7
  function routeDates(now = new Date(), firstTime = false) {
    const start = firstTime
      ? new Date(now.getFullYear(), now.getMonth() - 1, 1)
      : new Date(now.getFullYear(), now.getMonth(), now.getDate() - ROUTE_LOOKBACK)
    const out = []
    for (let d = new Date(now.getFullYear(), now.getMonth(), now.getDate()); d >= start; d.setDate(d.getDate() - 1)) out.push(dayStr(d))
    return out
  }
  // One day of /api/routes -> [{ p, st, m, t, rt, s, c: [{ id, n }] }]. Only prices, job type,
  // status and crew. No customer names, phones, addresses or notes leave the browser.
  //   p  = productTotal (clipboard price before discounts)
  //   st = subtotal
  //   m  = other money numbers on the job (discounts, totals), keyed by their ops field name
  const MONEY_KEY = /discount|total|amount|price|charge|paid|tax|adjust/i
  const num = v => (v == null || v === '' || typeof v === 'boolean' ? NaN : Number(v))
  function moneyFields(a) {
    const out = {}
    for (const [k, v] of Object.entries(a || {})) {
      if (k === 'productTotal' || k === 'subtotal' || !MONEY_KEY.test(k)) continue
      if (isFinite(num(v))) out[k] = num(v)
      // e.g. discounts: [{ amount: 54 }] -> discounts_sum: 54
      else if (Array.isArray(v) && /discount|adjust/i.test(k)) {
        const sum = v.reduce((s, x) => s + (isFinite(num(x?.amount)) ? num(x.amount) : isFinite(num(x?.value)) ? num(x.value) : 0), 0)
        out[`${k}_sum`] = sum
        out[`${k}_count`] = v.length
      }
    }
    return out
  }
  // The routes array inside an /api/routes response (bare array, .routes or .data), or null when the shape is not recognised.
  // A recognised empty array means "no routes that day"; null means "unexpected response, do not trust it".
  function routesArray(json) {
    return Array.isArray(json) ? json : Array.isArray(json?.routes) ? json.routes : Array.isArray(json?.data) ? json.data : null
  }
  function stripRoutes(json) {
    const routes = routesArray(json) || []
    const jobs = []
    for (const r of routes) {
      const crew = (Array.isArray(r?.crewMembers) ? r.crewMembers : [])
        .map(m => ({ id: m?.id ?? null, n: `${m?.firstName ?? ''} ${m?.lastName ?? ''}`.trim() }))
        .filter(m => m.n)
      for (const a of Array.isArray(r?.appointments) ? r.appointments : []) {
        const p = a?.productTotal == null || a.productTotal === '' ? NaN : Number(a.productTotal)
        if (!isFinite(p)) continue
        const st = num(a.subtotal)
        jobs.push({ p, st: isFinite(st) ? st : null, m: moneyFields(a), t: a.type ?? null, rt: a.rawType ?? null, s: a.status ?? null, c: crew })
      }
    }
    return jobs
  }
  // Per-day maps kept in extension storage (stopDigests, dayCounts) would grow forever: keep the last PRUNE_DAYS days.
  const PRUNE_DAYS = 60
  function pruneByDay(map, now = new Date()) {
    const cut = dayStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() - PRUNE_DAYS))
    const out = {}
    for (const [k, v] of Object.entries(map || {})) if (k >= cut) out[k] = v
    return out
  }
  function stopsDigest(rows) { let h = 5381; const t = JSON.stringify(rows); for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return String(h) }
  return { stopsDigest, periods, backfillPeriods, strip, due, MIN_INTERVAL_MIN, FIELDS_TO_KEEP, SYNC_VERSION, routeDates, stripRoutes, routesArray, ROUTE_LOOKBACK, PRUNE_DAYS, pruneByDay }
})()

if (typeof module !== 'undefined') module.exports = TMSync
