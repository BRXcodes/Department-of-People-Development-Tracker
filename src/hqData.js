// HQ data: one place that loads, caches and refreshes what the HQ page shows.
// Use it in HQ (falls back to it when no `hq` prop is given) or once in App.jsx and pass the result down.
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { fetchLatestLeaderboard } from './leaderboardData'
import { timeAgo } from './hqInsights'
import { activeRows } from './softDelete'

export const STALE_MS = 120000        // refetch on return to foreground when older than this
export const POLL_MS = 300000         // and every 5 minutes while the app is visible
export const ROW_CAP = 4999

const EMPTY = { attMembers: [], attIncidents: [], safetyMembers: [], safetyIncidents: [], coachingLogs: [], wins: [], leader: null }
let cache = null // survives HQ unmounting (profile and back, tab switches)

export { timeAgo }
const isMissing = e => /does not exist|could not find the table|schema cache/i.test(e?.message || '')

// Fetch everything. Never throws. Returns { data, error, hqTablesMissing }:
// `data` has only the lists that loaded, so the caller can keep old values for the rest.
export async function fetchHqData() {
  const q = (table, order) => supabase.from(table).select('*').order(order.col, { ascending: order.asc }).range(0, ROW_CAP)
  // People lists hide soft-removed rows (removed_at); falls back to everyone when the column does not exist.
  const people = table => activeRows(table, f => { const b = supabase.from(table).select('*'); return (f ? b.is('removed_at', null) : b).order('name', { ascending: true }).range(0, ROW_CAP) })
  let results
  try {
    results = await Promise.all([
      people('attendance_members'),
      q('attendance_incidents', { col: 'date', asc: false }),
      people('safety_members'),
      q('safety_incidents', { col: 'date', asc: false }),
      q('coaching_logs', { col: 'created_at', asc: false }),
      q('employee_wins', { col: 'date', asc: false }),
      fetchLatestLeaderboard('this_month'),
    ])
  } catch (e) {
    return { data: null, error: `Could not load team data: ${e.message || 'network error'}`, hqTablesMissing: false }
  }
  const [am, ai, sm, si, cl, ew, lb] = results
  const hard = [am, ai, sm, si].find(r => r.error)
  if (hard) return { data: null, error: `Could not load team data: ${hard.error.message}`, hqTablesMissing: false }
  const hqErr = [cl, ew].find(r => r.error)
  const hqTablesMissing = !!hqErr && isMissing(hqErr.error)
  return {
    data: {
      attMembers: am.data || [], attIncidents: ai.data || [], safetyMembers: sm.data || [], safetyIncidents: si.data || [],
      ...(cl.error ? {} : { coachingLogs: cl.data || [] }), ...(ew.error ? {} : { wins: ew.data || [] }),
      ...(lb.error ? {} : { leader: lb.snapshot }),
    },
    error: hqErr && !hqTablesMissing ? `Could not load coaching and wins: ${hqErr.error.message}` : null,
    hqTablesMissing,
    leaderError: lb.error ? (lb.missingTable ? 'missing' : lb.error.message) : null,
  }
}

/**
 * Returns { ...lists, leader, loading, loadError, hqTablesMissing, updatedAt, refreshing, reload, set }.
 * `set(key, updater)` changes one list in place (optimistic updates) and keeps the cache in step.
 * Pass { enabled: false } to do nothing (when the parent already supplies the data).
 */
export function useHqData({ enabled = true } = {}) {
  const [state, setState] = useState(() => ({
    data: cache?.data || EMPTY, updatedAt: cache?.updatedAt || 0, loading: enabled && !cache,
    loadError: null, hqTablesMissing: cache?.hqTablesMissing || false, refreshing: false,
  }))
  const busy = useRef(false)
  const updatedRef = useRef(state.updatedAt)
  updatedRef.current = state.updatedAt

  const reload = useCallback(async ({ silent = true } = {}) => {
    if (busy.current) return
    busy.current = true
    setState(s => ({ ...s, loading: s.updatedAt === 0, refreshing: true }))
    const r = await fetchHqData()
    busy.current = false
    setState(s => {
      // On a failed refresh keep what is on screen and say when it is from.
      const next = r.data
        ? { data: { ...s.data, ...r.data }, updatedAt: Date.now(), loadError: r.error, hqTablesMissing: r.hqTablesMissing }
        : { data: s.data, updatedAt: s.updatedAt, loadError: r.error, hqTablesMissing: s.hqTablesMissing }
      const merged = { ...s, ...next, loading: false, refreshing: false }
      if (r.data) cache = { data: merged.data, updatedAt: merged.updatedAt, hqTablesMissing: merged.hqTablesMissing }
      return merged
    })
  }, [])

  useEffect(() => {
    if (!enabled) return
    reload({ silent: true })
    const refreshIfOld = () => {
      if (document.visibilityState === 'visible' && Date.now() - updatedRef.current > STALE_MS) reload({ silent: true })
    }
    const poll = setInterval(refreshIfOld, POLL_MS)
    const onVis = () => refreshIfOld()
    const onOnline = () => reload({ silent: true })
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('online', onOnline)
    return () => { clearInterval(poll); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('online', onOnline) }
  }, [enabled, reload])

  const set = useCallback((key, updater) => {
    setState(s => {
      const data = { ...s.data, [key]: typeof updater === 'function' ? updater(s.data[key]) : updater }
      if (cache) cache = { ...cache, data }
      return { ...s, data }
    })
  }, [])

  return { ...state.data, loading: state.loading, loadError: state.loadError, hqTablesMissing: state.hqTablesMissing, updatedAt: state.updatedAt, refreshing: state.refreshing, reload, set }
}
