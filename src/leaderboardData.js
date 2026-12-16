import { supabase } from './supabase'

// Newest snapshot for a period ('this_month' | 'last_month').
// Returns { snapshot, error, missingTable }.
export async function fetchLatestLeaderboard(period) {
  const { data, error } = await supabase
    .from('leaderboard_snapshots')
    .select('period, period_date, entries, captured_at')
    .eq('period', period)
    .order('captured_at', { ascending: false })
    .limit(1)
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
