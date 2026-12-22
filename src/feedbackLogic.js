// Pure rules for the Feedback page: validation, labels, statuses.
export const FEEDBACK_MAX = 1000
export const NAME_MAX = 60
export const KINDS = [
  { key: 'idea', label: 'I have an idea', placeholder: 'What would make your day easier?' },
  { key: 'bug', label: "Something's broken", placeholder: 'What happened? What did you tap?' },
]
export const CATEGORIES = [
  { key: 'eod', label: 'End of Day' },
  { key: 'leaderboard', label: 'Leaderboard' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'gauntlet', label: 'Gauntlet' },
  { key: 'other', label: 'Something else' },
]
export const STATUSES = [
  { key: 'new', label: 'New' },
  { key: 'seen', label: 'Seen' },
  { key: 'planned', label: 'Planned' },
  { key: 'done', label: 'Done' },
  { key: 'no', label: 'Not doing' },
]
const statusLabel = k => STATUSES.find(s => s.key === k)?.label || 'New'
export { statusLabel }

/** Check and clean a submission. Returns { ok, error, value }. */
export function validateFeedback({ kind, category, author, message }) {
  const msg = String(message || '').trim()
  if (!msg) return { ok: false, error: 'Write a message first.' }
  if (msg.length > FEEDBACK_MAX) return { ok: false, error: `Keep it under ${FEEDBACK_MAX} characters.` }
  return {
    ok: true,
    value: {
      kind: kind === 'bug' ? 'bug' : 'idea',
      category: CATEGORIES.some(c => c.key === category) ? category : 'other',
      author: String(author || '').trim().slice(0, NAME_MAX) || null,
      message: msg,
    },
  }
}

/** Manager inbox filter: status chip ('open' = new+seen+planned, 'all') and optional kind. */
export function filterInbox(rows, { status = 'open', kind = 'all' } = {}) {
  const open = ['new', 'seen', 'planned']
  const list = rows.filter(r => {
    if (kind !== 'all' && r.kind !== kind) return false
    if (status === 'all') return true
    if (status === 'open') return open.includes(r.status || 'new')
    return (r.status || 'new') === status
  })
  // Unread first, then newest first.
  return list.slice().sort((a, b) => {
    const an = (a.status || 'new') === 'new' ? 0 : 1, bn = (b.status || 'new') === 'new' ? 0 : 1
    if (an !== bn) return an - bn
    return String(b.created_at || '').localeCompare(String(a.created_at || ''))
  })
}
export const countNew = rows => rows.filter(r => (r.status || 'new') === 'new').length

/** Text a manager can paste into a bug report. */
export function feedbackAsText(r) {
  return [`${r.kind === 'bug' ? 'BUG' : 'IDEA'} (${r.category || 'other'}) from ${r.author || 'anonymous'}`, r.message, r.page ? `Page: ${r.page}` : '', r.device ? `Device: ${r.device}` : ''].filter(Boolean).join('\n')
}

/** True when a Supabase error means the table is not created yet. */
export function isMissingTable(error) {
  if (!error) return false
  const s = `${error.code || ''} ${error.message || ''}`.toLowerCase()
  return s.includes('42p01') || s.includes('pgrst205') || s.includes('does not exist') || s.includes('schema cache') || s.includes('could not find the table')
}
