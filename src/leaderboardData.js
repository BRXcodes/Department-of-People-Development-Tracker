import { supabase } from './supabase'
import { lastMonthEnd, snapshotIsEmpty, pickThisMonth, pickLastMonth } from './lbLogic'
export { lastMonthEnd }
const isMissing = error => /relation .* does not exist|could not find the table|schema cache/i.test(error?.message || '')
const COLS = 'period, period_date, entries, captured_at'
const newest = q => q.order('period_date', { ascending: false }).order('captured_at', { ascending: false }).limit(1)
// Newest snapshot for a period ('this_month' | 'last_month').
// One sync saves this month, last month and older months at the same moment, so "newest" alone
// can't tell them apart: order by the month the snapshot is for first, then by when it was taken.
// Returns { snapshot, error, missingTable, fallback, expectedDate, carriedOver }.
//   last_month: asks for the exact month-end row. If it is missing, returns the newest older row with fallback: true.
//   this_month: with { carryOver: true }, an empty board (the 1st of the month) is replaced by last month's,
//               with carriedOver: 'last_month'. Off by default so HQ and Profile keep their current behavior.
export async function fetchLatestLeaderboard(period, { carryOver = false } = {}) {
  const base = () => supabase.from('leaderboard_snapshots').select(COLS).eq('period', period)
  const fail = error => ({ snapshot: null, error, missingTable: isMissing(error), fallback: false, carriedOver: null })
  if (period === 'last_month') {
    const expectedDate = lastMonthEnd()
    const exact = await newest(base().eq('period_date', expectedDate))
    if (exact.error) return fail(exact.error)
    let any = null
    if (!exact.data?.length) {
      const r = await newest(base())
      if (r.error) return fail(r.error)
      any = r.data?.[0] ?? null
    }
    return { error: null, missingTable: false, carriedOver: null, ...pickLastMonth(exact.data?.[0] ?? null, any, expectedDate) }
  }
  const cur = await newest(base())
  if (cur.error) return fail(cur.error)
  const thisSnap = cur.data?.[0] ?? null
  let lastSnap = null
  if (carryOver && thisSnap) {
    if (snapshotIsEmpty(thisSnap)) { // only fetch last month when this month has no jobs yet
      const r = await newest(supabase.from('leaderboard_snapshots').select(COLS).eq('period', 'last_month').eq('period_date', lastMonthEnd()))
      lastSnap = r.data?.[0] ?? null
    }
  }
  return { error: null, missingTable: false, fallback: false, ...pickThisMonth(thisSnap, lastSnap, carryOver) }
}
export function syncedAgo(iso) {
  if (!iso) return 'never'
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 48) return `${hrs}h ago`
  return `${Math.round(hrs / 24)} days ago`
}
// Synced route days (per-job prices) for the month of `periodDate` (YYYY-MM-DD), up to that date.
// Returns { days, error, missingTable }.
export async function fetchRouteDays(periodDate) {
  if (!periodDate) return { days: [], error: null, missingTable: false }
  const { data, error } = await supabase
    .from('route_days')
    .select('day, jobs')
    .gte('day', `${periodDate.slice(0, 7)}-01`)
    .lte('day', periodDate)
  if (error) return { days: [], error, missingTable: isMissing(error) }
  return { days: data || [], error: null, missingTable: false }
}
