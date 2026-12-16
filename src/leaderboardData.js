import { supabase } from './supabase'

// Last day of the previous month, local time: "2026-11-30" in December.
export function lastMonthEnd(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), 0)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Newest snapshot for a period ('this_month' | 'last_month').
// One sync saves this month, last month and older months at the same moment, so "newest" alone
// can't tell them apart: order by the month the snapshot is for first, then by when it was taken.
// Last month asks for the exact month-end date and only falls back to the latest month if that's missing.
// Returns { snapshot, error, missingTable }.
export async function fetchLatestLeaderboard(period) {
  const base = () => supabase.from('leaderboard_snapshots').select('period, period_date, entries, captured_at').eq('period', period)
  let q = base()
  if (period === 'last_month') q = q.eq('period_date', lastMonthEnd())
  let { data, error } = await q.order('period_date', { ascending: false }).order('captured_at', { ascending: false }).limit(1)
  if (!error && !data?.length && period === 'last_month') {
    ({ data, error } = await base().order('period_date', { ascending: false }).order('captured_at', { ascending: false }).limit(1))
  }
  if (error) {
    const missingTable = /relation .* does not exist|could not find the table|schema cache/i.test(error.message)
    return { snapshot: null, error, missingTable }
  }
  return { snapshot: data?.[0] ?? null, error: null, missingTable: false }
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
  if (error) {
    const missingTable = /relation .* does not exist|could not find the table|schema cache/i.test(error.message)
    return { days: [], error, missingTable }
  }
  return { days: data || [], error: null, missingTable: false }
}
