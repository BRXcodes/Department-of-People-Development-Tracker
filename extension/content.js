// Runs on ops.1800gotjunk.com pages. Fetches the leaderboard with the page's own
// login session (the browser attaches it automatically), keeps only the listed stats,
// and hands the result to background.js, which saves it to Supabase. It also pulls the
// day's routes for per-job clipboard prices (no customer details).
/* global TMSync, TMStops, chrome */
(function () {
  const FRANCHISE_ID = '0011H00002FKNUjQAP'
  const RETRY_PARTIAL_MIN = 10 // after a partial sync, try the missing period again this soon

  let running = false
  async function runSync() {
    if (running) return // a page load and the background timer can ask at the same moment
    running = true
    try { await runSyncBody() } finally { running = false }
  }
  // The background timer (alarms) asks an open ops tab to sync. The 60 minute throttle still applies.
  chrome.runtime.onMessage.addListener(msg => { if (msg?.type === 'sync-now') runSync() })
  runSync()
  async function runSyncBody() {
  // A new extension version that syncs different fields starts fresh: sync now and re-pull history.
  const { syncVersion } = await chrome.storage.local.get('syncVersion')
  if (syncVersion !== TMSync.SYNC_VERSION) {
    await chrome.storage.local.remove(['lastSync', 'backfilled', 'routesBackfilled'])
    await chrome.storage.local.set({ syncVersion: TMSync.SYNC_VERSION })
  }
  const { lastSync } = await chrome.storage.local.get('lastSync')
  if (!TMSync.due(lastSync)) return

  // If the page navigates away mid-sync, in-flight requests get cancelled ("Failed to fetch").
  let leaving = false
  addEventListener('pagehide', () => { leaving = true })

  const sleep = ms => new Promise(r => setTimeout(r, ms))

  const routesDone = syncRoutes() // runs alongside the leaderboard; reports its own errors
  async function fetchPeriod(p) {
    let lastErr
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await sleep(1500 * attempt)
      if (leaving) break
      try {
        const res = await fetch(`/api/leaderboard?period=mtd&date=${p.date}`, {
          credentials: 'include',
          headers: { 'x-franchise-id': FRANCHISE_ID },
        })
        if (res.status === 401 || res.status === 403) throw new Error(`HTTP ${res.status} (not logged in?)`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const json = await res.json()
        return { period: p.period, period_date: p.date, entries: TMSync.strip(json.entries) }
      } catch (err) {
        lastErr = err
        if (/HTTP 40[13]/.test(err.message)) break // retrying won't help
      }
    }
    const why = leaving ? 'page changed before the sync finished' : lastErr?.message || 'unknown'
    throw new Error(`${p.period}: ${why}`)
  }

  // One time per install: also pull the 6 months before last month, so People Development
  // can see multi-month trends right away. Months with no data are skipped.
  const { backfilled } = await chrome.storage.local.get('backfilled')
  const backfill = backfilled ? [] : TMSync.backfillPeriods()
  const results = await Promise.allSettled(TMSync.periods().map(fetchPeriod))
  const history = backfill.length ? await Promise.allSettled(backfill.map(fetchPeriod)) : []
  const historySnaps = history.filter(r => r.status === 'fulfilled' && r.value.entries.length).map(r => r.value)
  const snapshots = results.filter(r => r.status === 'fulfilled').map(r => r.value)
  const failures = results.filter(r => r.status === 'rejected').map(r => r.reason.message)

  if (snapshots.length === 0) {
    await chrome.storage.local.set({ lastError: `Fetch ${failures.join('; ')}`, lastErrorAt: new Date().toISOString() })
    return // nothing saved; tries again on the next ops page load
  }

  const reply = await chrome.runtime.sendMessage({ type: 'save-snapshots', snapshots: [...snapshots, ...historySnaps] })
  if (reply?.ok && backfill.length && history.every(r => r.status === 'fulfilled')) {
    await chrome.storage.local.set({ backfilled: new Date().toISOString(), backfilledMonths: historySnaps.length })
  }
  const now = Date.now()
  if (!reply?.ok) {
    await chrome.storage.local.set({ lastError: `Save: ${reply?.error || 'unknown error'}`, lastErrorAt: new Date(now).toISOString() })
    toast('Team Manager: sync failed (click the extension icon for details)', true)
    return
  }

  const count = snapshots[0].entries.length
  if (failures.length) {
    // Saved what worked. Mark the sync as older than it is so the rest retries in ~10 min, not an hour.
    const retryAt = new Date(now - (TMSync.MIN_INTERVAL_MIN - RETRY_PARTIAL_MIN) * 60000).toISOString()
    await chrome.storage.local.set({
      lastSync: retryAt, lastCount: count,
      lastError: `Saved ${snapshots.map(s => s.period).join(', ')}. Missed ${failures.join('; ')}. Retrying in ~${RETRY_PARTIAL_MIN} min.`,
      lastErrorAt: new Date(now).toISOString(),
    })
    toast(`Team Manager: synced ${count} people (one month will retry)`)
  } else {
    await chrome.storage.local.set({ lastSync: new Date(now).toISOString(), lastError: null, lastCount: count })
    toast(`Team Manager: synced ${count} people`)
  }

  await routesDone
  // Per-job prices for the price-point chart. One request per day, 3 at a time.
  async function syncRoutes() {
    try {
      const { routesBackfilled } = await chrome.storage.local.get('routesBackfilled')
      const dates = TMSync.routeDates(new Date(), !routesBackfilled)
      const days = [], stops = [], missed = [], warnings = []
      const { dayCounts = {} } = await chrome.storage.local.get('dayCounts')
      const newCounts = {}
      const { stopDigests = {} } = await chrome.storage.local.get('stopDigests')
      const newDigests = {}
      let next = 0
      async function worker() {
        while (next < dates.length && !leaving) {
          const day = dates[next++]
          try {
            const res = await fetch(`/api/routes?date=${day}`, { credentials: 'include', headers: { 'x-franchise-id': FRANCHISE_ID } })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            const json = await res.json()
            const captured_at = new Date().toISOString()
            // B5: never let an odd, logged-out or empty answer replace a good day.
            const arr = TMSync.routesArray(json)
            if (arr === null) throw new Error('unexpected response shape')
            const jobs = TMSync.stripRoutes(arr)
            if (jobs.length === 0) {
              if (dayCounts[day] > 0) warnings.push(`${day} came back empty (was ${dayCounts[day]} jobs), kept the saved day`)
              await sleep(250)
              continue
            }
            days.push({ day, jobs, captured_at })
            newCounts[day] = jobs.length
            const rows = TMStops.stripStops(arr, day)
            const dg = TMSync.stopsDigest(rows)
            if (rows.length && stopDigests[day] !== dg) { stops.push(...rows.map(r => ({ ...r, captured_at }))); newDigests[day] = dg }
          } catch (err) {
            missed.push(`${day} ${err.message}`)
          }
          await sleep(250) // go easy on the ops server
        }
      }
      await Promise.all([worker(), worker(), worker()])
      if (days.length === 0 && missed.length) throw new Error(missed[0])
      if (days.length === 0) {
        await chrome.storage.local.set({ routesSync: new Date().toISOString(), routesDays: 0, routesError: warnings.length ? `Routes: ${warnings.slice(0, 3).join('; ')}` : null })
        return
      }
      const reply = await chrome.runtime.sendMessage({ type: 'save-route-days', days })
      if (!reply?.ok) throw new Error(`save: ${reply?.error || 'unknown error'}`)
      // Stops are saved separately so a problem here never fails the route_days save above.
      if (stops.length) {
        for (let i = 0; i < stops.length; i += 1000) {
          const r = await chrome.runtime.sendMessage({ type: 'save-route-stops', rows: stops.slice(i, i + 1000) })
          if (!r?.ok) { await chrome.storage.local.set({ stopsError: `Stops: ${r?.error || 'unknown error'}` }); break }
          if (i + 1000 >= stops.length) await chrome.storage.local.set({ stopDigests: TMSync.pruneByDay({ ...stopDigests, ...newDigests }), stopsSync: new Date().toISOString(), stopsRows: stops.length, stopsError: null })
        }
      }
      const notes = [...(missed.length ? [`Missed ${missed.length} day(s): ${missed.slice(0, 3).join('; ')}`] : []), ...warnings.slice(0, 3)]
      const done = { routesSync: new Date().toISOString(), routesDays: days.length, routesError: notes.length ? notes.join(' · ') : null, dayCounts: TMSync.pruneByDay({ ...dayCounts, ...newCounts }) }
      if (!routesBackfilled && missed.length === 0) done.routesBackfilled = done.routesSync
      await chrome.storage.local.set(done)
    } catch (err) {
      await chrome.storage.local.set({ routesError: `Routes: ${err.message}`, routesErrorAt: new Date().toISOString() })
    }
  }
  function toast(text, isError) {
    if (leaving || !document.body) return
    const el = document.createElement('div')
    el.textContent = text
    el.style.cssText = `position:fixed;bottom:18px;right:18px;z-index:2147483647;padding:10px 14px;border-radius:10px;
      font:600 13px system-ui,sans-serif;color:#fff;background:${isError ? '#E11D48' : '#4F46E5'};
      box-shadow:0 8px 24px rgba(0,0,0,.25);transition:opacity .4s`
    document.body.appendChild(el)
    setTimeout(() => { el.style.opacity = '0' }, 3500)
    setTimeout(() => el.remove(), 4000)
  }
  }
})()
