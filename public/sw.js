/* Service worker: push notifications + offline app shell.
   Never caches Supabase or any cross-origin request: live data must always come from the network. */
const BUILD = '__BUILD_ID__' // stamped by vite.config.js at build time
let PRECACHE = ['/']
try { PRECACHE = JSON.parse('__PRECACHE_LIST__') } catch (e) { /* dev: shell only */ }
const CACHE = 'shell-' + BUILD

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
        const timer = setTimeout(() => caches.match('/index.html').then((r) => r && resolve(r)), 3000)
        fetch(req).then((res) => {
          clearTimeout(timer)
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/index.html', copy)) }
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
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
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
