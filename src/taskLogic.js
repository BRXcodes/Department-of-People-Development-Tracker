// Pure helpers for the task board: completion toggling and merging. No React, no Supabase.

/** Tap cycle for a task day: nothing -> done -> missed -> nothing. Each step is ONE database call. */
export function nextCompletion(current) {
  if (!current) return { op: 'insert', status: 'done' }
  if (current === 'done') return { op: 'update', status: 'missed' }
  return { op: 'delete', status: null }
}

/** Return a new tasks array with one day's status set (status null clears it). */
export function applyCompletion(tasks, taskId, day, status) {
  return tasks.map(t => {
    if (t.id !== taskId) return t
    const completions = { ...(t.completions || {}) }
    if (status) completions[day] = status
    else delete completions[day]
    return { ...t, completions }
  })
}

/** Attach completions to tasks in one pass (Map lookup, not a find per completion). */
export function mergeCompletions(tasks, completions) {
  const byId = new Map()
  const out = (tasks || []).map(t => {
    const task = { ...t, memberId: t.member_id, completions: {} }
    byId.set(task.id, task)
    return task
  })
  for (const c of completions || []) {
    const task = byId.get(c.task_id)
    if (task) task.completions[c.day] = c.status || 'done'
  }
  return out
}

/** Read every row of a table past the 1000-row API cap. `page(from, to)` returns { data, error }. */
export async function fetchAllRows(page, size = 1000, maxPages = 50) {
  const rows = []
  for (let i = 0; i < maxPages; i++) {
    const { data, error } = await page(i * size, i * size + size - 1)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length < size) break
  }
  return rows
}

/** Unique members by name, first one wins (the reminder list shows each person once). */
export function uniqueByName(list) {
  const seen = new Set()
  return list.filter(m => (seen.has(m.name) ? false : (seen.add(m.name), true)))
}

/** New Week: tasks dated today or later (planned ahead, e.g. People Dev) are kept; the rest are cleared. */
export function splitForNewWeek(tasks, today) {
  const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d)
  const future = t => Array.isArray(t.days) && t.days.length > 0 && t.days.some(d => isDate(d) && d >= today)
  return { keep: tasks.filter(future), clear: tasks.filter(t => !future(t)) }
}
