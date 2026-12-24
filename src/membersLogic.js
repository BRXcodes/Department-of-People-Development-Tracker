// Removing team members: which ones have tasks (so the manager is told before they go).
export function removalSummary(removed, tasks) {
  return removed.map(m => ({ id: m.id, name: m.name, tasks: tasks.filter(t => t.memberId === m.id).length }))
}
// Rows that must have a name before saving: people who already exist (a blank one would delete them).
export function blankExisting(list, originalIds) {
  return list.filter(m => !m._removed && originalIds.has(m.id) && !String(m.name || '').trim())
}
