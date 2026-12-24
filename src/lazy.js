import { lazy } from 'react'
// React.lazy that retries once (a flaky signal or a fresh deploy can fail the first chunk fetch).
export function retryImport(load, wait = 800) {
  return () => load().catch(() => new Promise(r => setTimeout(r, wait)).then(load))
}
export const lazyRetry = load => lazy(retryImport(load))
