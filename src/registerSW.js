import { toast } from './toast'
// Registers the service worker (production only) and shows "New version ready" when an update is waiting.
// The update never swaps in by itself, so nobody loses a half-filled End of Day form.
export function registerSW() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', async () => {
    let reg
    try { reg = await navigator.serviceWorker.register('/sw.js') } catch (e) { console.warn('SW register failed', e); return }
    let reloading = false
    const hadController = !!navigator.serviceWorker.controller // first visit: claim() must not reload the page
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloading) { reloading = true; window.location.reload() } })
    const offer = worker => toast('New version ready.', { sticky: true, action: { label: 'Refresh', run: () => worker.postMessage('SKIP_WAITING') } })
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting)
    reg.addEventListener('updatefound', () => {
      const w = reg.installing
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w) })
    })
    const check = () => reg.update().catch(() => {})
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check() })
    setInterval(check, 30 * 60 * 1000)
  })
}
