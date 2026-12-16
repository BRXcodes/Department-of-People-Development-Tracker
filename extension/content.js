// Runs on ops.1800gotjunk.com pages. Fetches the leaderboard with the page's own
// login session (the browser attaches it automatically), strips revenue, and
// hands the result to background.js, which saves it to Supabase.
/* global TMSync, chrome */
(async function () {
  const FRANCHISE_ID = '0011H00002FKNUjQAP'

  const { lastSync } = await chrome.storage.local.get('lastSync')
  if (!TMSync.due(lastSync)) return

  const snapshots = []
  for (const p of TMSync.periods()) {
    try {
      const res = await fetch(`/api/leaderboard?period=mtd&date=${p.date}`, {
        credentials: 'include',
        headers: { 'x-franchise-id': FRANCHISE_ID },
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json()
      snapshots.push({ period: p.period, period_date: p.date, entries: TMSync.strip(json.entries) })
    } catch (err) {
      // Not logged in yet, or the page is still loading auth. Try again on the next page load.
      await chrome.storage.local.set({ lastError: `Fetch ${p.period}: ${err.message}`, lastErrorAt: new Date().toISOString() })
      return
    }
  }

  const reply = await chrome.runtime.sendMessage({ type: 'save-snapshots', snapshots })
  if (reply?.ok) {
    await chrome.storage.local.set({ lastSync: new Date().toISOString(), lastError: null, lastCount: snapshots[0].entries.length })
    toast(`Team Manager: synced ${snapshots[0].entries.length} people`)
  } else {
    await chrome.storage.local.set({ lastError: `Save: ${reply?.error || 'unknown error'}`, lastErrorAt: new Date().toISOString() })
    toast('Team Manager: sync failed (click the extension icon for details)', true)
  }

  function toast(text, isError) {
    const el = document.createElement('div')
    el.textContent = text
    el.style.cssText = `position:fixed;bottom:18px;right:18px;z-index:2147483647;padding:10px 14px;border-radius:10px;
      font:600 13px system-ui,sans-serif;color:#fff;background:${isError ? '#E11D48' : '#4F46E5'};
      box-shadow:0 8px 24px rgba(0,0,0,.25);transition:opacity .4s`
    document.body.appendChild(el)
    setTimeout(() => { el.style.opacity = '0' }, 3500)
    setTimeout(() => el.remove(), 4000)
  }
})()
