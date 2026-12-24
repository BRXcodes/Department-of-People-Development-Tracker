// Tiny toast bus. Any file can `import { toast } from './toast'` and call toast('Saved').
// <ToastHost /> (components/Toast.jsx) shows them. No React in here so it is easy to test.
const listeners = new Set()
let seq = 0
export function toast(message, opts = {}) {
  const t = { id: ++seq, message: String(message), kind: opts.kind || 'info', action: opts.action || null, sticky: !!opts.sticky, ms: opts.ms || 5000 }
  listeners.forEach(fn => fn(t))
  return t.id
}
export const toastError = (m, opts = {}) => toast(m, { ...opts, kind: 'error' })
export function subscribeToasts(fn) { listeners.add(fn); return () => listeners.delete(fn) }
