// Optional HQ data that loads after the first paint: People Development history and this month's synced route prices.
// Each part fails soft: if a table is missing the panel that needs it hides itself.
import { useEffect, useState } from 'react'
import { loadPdData } from './pdData'
import { fetchRouteDays } from './leaderboardData'
import { supabase } from './supabase'

let pdCache = null
export function useHqExtras({ enabled, leaderDate }) {
  const [pd, setPd] = useState(pdCache)
  const [routes, setRoutes] = useState(null) // { days, key }
  useEffect(() => {
    if (!enabled) return
    let live = true
    const t = setTimeout(() => {
      loadPdData().then(d => { if (live && d) { pdCache = d; setPd(d) } }).catch(() => {})
    }, 150)
    return () => { live = false; clearTimeout(t) }
  }, [enabled])
  useEffect(() => {
    if (!enabled || !leaderDate) return
    let live = true
    fetchRouteDays(leaderDate).then(r => { if (live) setRoutes({ days: r && !r.error ? (r.days || null) : null, key: leaderDate }) }).catch(() => {})
    return () => { live = false }
  }, [enabled, leaderDate])
  return { pd, routeDays: routes && routes.key === leaderDate ? routes.days : null }
}

// Everything the digest needs that HQ does not already hold. Each part is null when it could not be read.
export async function loadDigestInputs(range, priorStart) {
  const ok = r => (r.error ? null : r.data || [])
  const monthEarlier = new Date(`${priorStart}T12:00:00`); monthEarlier.setDate(monthEarlier.getDate() - 40)
  const snapFrom = `${monthEarlier.getFullYear()}-${String(monthEarlier.getMonth() + 1).padStart(2, '0')}-01`
  const [routes, snaps] = await Promise.all([
    supabase.from('route_days').select('day, jobs').gte('day', priorStart).lte('day', range.end),
    supabase.from('leaderboard_snapshots').select('period, period_date, entries, captured_at').in('period', ['this_month', 'last_month']).gte('period_date', snapFrom).lte('period_date', range.end).order('period_date', { ascending: false }).order('captured_at', { ascending: false }).limit(14),
  ])
  return { routeDays: ok(routes), snapshots: ok(snaps) }
}
