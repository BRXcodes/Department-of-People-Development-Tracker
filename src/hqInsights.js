// One-sentence takeaways above the Insights charts. Pure.
const WEEKDAYS = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays']

// monthly: [{ label, count }] oldest first (last item = this month).
export function monthlyTakeaway(monthly) {
  if (!monthly || monthly.length < 2) return ''
  const cur = monthly[monthly.length - 1], prev = monthly[monthly.length - 2]
  if (!cur.count && !prev.count) return 'No incidents the last two months.'
  if (cur.count === prev.count) return `${cur.count} incidents this month, same as last month.`
  return `${cur.count} incident${cur.count === 1 ? '' : 's'} this month vs ${prev.count} in ${prev.label}.`
}
// weekday: [{ label, count }] Monday-first. Says something only when one day clearly stands out.
export function weekdayTakeaway(weekday, minTotal = 5, share = 0.3) {
  const total = (weekday || []).reduce((s, d) => s + d.count, 0)
  if (total < minTotal) return total ? 'Not enough attendance incidents yet to see a weekday pattern.' : ''
  const top = weekday.reduce((a, b) => (b.count > a.count ? b : a))
  const pct = Math.round((top.count / total) * 100)
  return top.count / total >= share ? `${WEEKDAYS[weekday.indexOf(top)]} have ${pct}% of attendance incidents.` : 'No single weekday stands out.'
}
// top: [[name, n]] sorted desc; total90 = all incidents in 90 days.
export function topTakeaway(top, total90) {
  if (!top || !top.length || !total90) return ''
  const [name, n] = top[0]
  return `${name.split(' ')[0]} has ${n} of ${total90} incidents.`
}

export function timeAgo(ms, now = Date.now()) {
  if (!ms) return 'never'
  const s = Math.max(0, Math.round((now - ms) / 1000))
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  return h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`
}
