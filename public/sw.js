/* Service worker: push notifications + offline app shell.
   Never caches Supabase or any cross-origin request: live data must always come from the network. */
const BUILD = '__BUILD_ID__' // stamped by vite.config.js at build time
let PRECACHE = ['/']
try { PRECACHE = JSON.parse('__PRECACHE_LIST__') } catch (e) { /* dev: shell only */ }
const CACHE = 'shell-' + BUILD
const SHELL_MAX_AGE = 24 * 3600 * 1000 // a saved shell older than this is not served just because the network is slow
// Pure helpers (tested in tests/unit/sw.test.mjs).
// Only real files are cached: a SPA fallback can answer a missing /assets/ file with index.html and status 200.
function isCacheableAsset(pathname, contentType) {
  const ct = String(contentType || '').toLowerCase()
  if (!ct || ct.includes('text/html')) return false
  if (pathname.startsWith('/assets/')) return /javascript|ecmascript|text\/css|font|woff|image\//.test(ct)
  return pathname.startsWith('/fonts/') || pathname.startsWith('/icons/')
}
function isHtml(contentType) { return String(contentType || '').toLowerCase().includes('text/html') }
function shellUsableOnSlow(cachedAt, now) { return Number.isFinite(cachedAt) && now - cachedAt >= 0 && now - cachedAt < SHELL_MAX_AGE }

self.addEventListener('install', (event) => {
  // No skipWaiting here: the page asks for it (tap "Refresh") so nobody loses a half-filled form.
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE.concat(['/index.html']))).catch(() => {}))
})

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('shell-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return // Supabase, storage, anything external: network only
  if (url.pathname === '/sw.js') return

  // Page loads: network first (3 s), fall back to the cached shell when offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      new Promise((resolve) => {
        // Slow network: show the saved shell only while it is recent. Otherwise keep waiting for the network.
        const timer = setTimeout(() => caches.match('/index.html').then((r) => {
          if (r && shellUsableOnSlow(Number(r.headers.get('x-sw-cached-at')), Date.now())) resolve(r)
        }), 3000)
        fetch(req).then(async (res) => {
          clearTimeout(timer)
          if (res.ok && isHtml(res.headers.get('content-type'))) {
            const copy = res.clone()
            caches.open(CACHE).then(async (c) => {
              const headers = new Headers(copy.headers); headers.set('x-sw-cached-at', String(Date.now()))
              c.put('/index.html', new Response(await copy.blob(), { status: 200, headers }))
            }).catch(() => {})
          }
          resolve(res)
        }).catch(() => { clearTimeout(timer); caches.match('/index.html').then((r) => resolve(r || Response.error())) })
      })
    )
    return
  }

  // Hashed build files, fonts, icons: cache first.
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/fonts/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok && isCacheableAsset(url.pathname, res.headers.get('content-type'))) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {}) }
        return res
      }))
    )
  }
})

self.addEventListener('push', (event) => {
  let data = { title: 'Task Reminder', body: 'You have tasks to complete today.' }
  try {
    data = event.data.json()
  } catch (e) {
    // use defaults
  }
  const options = {
    body: data.body,
    icon: '/favicon.svg',
    badge: '/favicon.svg',
    vibrate: [100, 50, 100],
    // Only a same-origin path from the payload is used; anything else opens the app root.
    data: { url: typeof data.url === 'string' && /^\/(?!\/)/.test(data.url) ? self.location.origin + data.url : self.location.origin },
  }
  event.waitUntil(self.registration.showNotification(data.title, options))
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data?.url || '/'
  event.waitUntil(clients.openWindow(url))
})
