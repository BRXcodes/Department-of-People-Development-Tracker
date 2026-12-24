// Builds the Daily off the main thread. Message in: { day }. Message out: { day, scenario, best } or { day, error }.
import { daily } from './index.js'
self.onmessage = e => {
  const { day } = e.data
  try { const { scenario, best } = daily(day); self.postMessage({ day, scenario, best }) }
  catch (err) { self.postMessage({ day, error: String(err && err.message || err) }) }
}
