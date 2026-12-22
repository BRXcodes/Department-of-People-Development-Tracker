// Numbers on a member card: only days up to today count, so next week's planned tasks don't dilute the ring.
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d)
// tasks: [{ days, completions }], today: 'YYYY-MM-DD' (Salt Lake).
// Returns { due, done, missed, open, later, pct }.
//  due = days up to and including today; missed = marked missed, or a past day nobody checked;
//  open = today, not checked yet; later = days after today. Days that aren't dates (old day names) count as due.
export function cardStats(tasks, today) {
  let due = 0, done = 0, missed = 0, open = 0, later = 0
  for (const t of tasks) {
    for (const d of t.days || []) {
      if (isDate(d) && d > today) { later++; continue }
      due++
      const st = t.completions?.[d]
      if (st === 'done') done++
      else if (st === 'missed' || (isDate(d) && d < today)) missed++
      else open++
    }
  }
  return { due, done, missed, open, later, pct: due > 0 ? Math.round((done / due) * 100) : 0 }
}
// Removing members: which ones have tasks (so the manager is told before they go).
export function removalSummary(removed, tasks) {
  return removed.map(m => ({ id: m.id, name: m.name, tasks: tasks.filter(t => t.memberId === m.id).length }))
}
// Rows that must have a name before saving: people who already exist (a blank one would delete them).
export function blankExisting(list, originalIds) {
  return list.filter(m => !m._removed && originalIds.has(m.id) && !String(m.name || '').trim())
}
