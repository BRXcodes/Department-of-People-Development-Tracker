import { useEffect, useRef } from 'react'
import { fetchTruckIssues, writesPending, writeCount } from './fleetData'
import { mergeTasks } from './fleetLogic'
// Keeps the truck issues in `tasks` fresh: every 20 s while the tab is visible, and when it comes back to the front.
// Polls only the truck team's rows. Other tasks are never touched.
export const SYNC_MS = 20000
export function useFleetSync(truckIds, setTasks, enabled = true) {
  const key = truckIds.join(',')
  const busy = useRef(false)
  useEffect(() => {
    if (!enabled || !key) return
    const ids = key.split(',')
    let dead = false
    async function pull() {
      if (dead || busy.current || document.hidden || writesPending()) return
      busy.current = true
      try {
        const epoch = writeCount()
        const fresh = await fetchTruckIssues(ids)
        if (!dead && !writesPending() && epoch === writeCount()) setTasks(prev => mergeTasks(prev, fresh, ids))
      } catch { /* offline or table busy: try again next tick */ } finally { busy.current = false }
    }
    const timer = setInterval(pull, SYNC_MS)
    const onVis = () => { if (!document.hidden) pull() }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('focus', pull)
    return () => { dead = true; clearInterval(timer); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', pull) }
  }, [key, enabled, setTasks])
}
