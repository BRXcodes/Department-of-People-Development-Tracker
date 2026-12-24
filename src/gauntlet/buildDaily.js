import { daily } from './index.js'
/** Build the Daily in a module Worker; fall back to the main thread if Workers are unavailable or fail. Returns { promise, cancel }. */
export function buildDaily(day) {
  let worker = null, dead = false
  const promise = new Promise((resolve, reject) => {
    const inline = () => { if (dead) return; setTimeout(() => { if (dead) return; try { resolve({ day, ...daily(day) }) } catch (e) { reject(e) } }, 30) }
    try {
      worker = new Worker(new URL('./dailyWorker.js', import.meta.url), { type: 'module' })
      worker.onmessage = e => { worker.terminate(); worker = null; e.data.error ? inline() : resolve(e.data) }
      worker.onerror = () => { worker?.terminate(); worker = null; inline() }
      worker.postMessage({ day })
    } catch { inline() }
  })
  return { promise, cancel() { dead = true; worker?.terminate(); worker = null } }
}
