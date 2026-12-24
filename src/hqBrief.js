// Pure helper for the HQ "Needs you today" list. No React, no network.
// Merges the per-topic brief lists into one row per person, with reasons ranked by severity.

export function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many ?? `${one}s`}`
}

// Lower rank = more urgent. Red reasons come first, then yellow, then blue (informational).
const RANK = { critical: -1, followLate: 0, nearLimit: 1, missed: 2, never: 3, followDue: 4, stale: 5, tasksToday: 6 }
const TONE_ORDER = { red: 0, yellow: 1, blue: 2 }

function shortRisk(note) {
  return note
    .replace(' attendance', '')
    .replace(/: next one is termination$/, ', next one is termination')
}

function followUpLabel(days) {
  if (days < 0) return `Follow-up ${plural(-days, 'day')} late`
  if (days === 0) return 'Follow-up due today'
  return `Follow-up due in ${plural(days, 'day')}`
}

/**
 * @param {object} brief  { followUps, nearLimit, missedTasks, dueToday, stale } as built in HQ.jsx
 *   followUps: [{ log, emp, days }]; nearLimit: [emp]; missedTasks: [emp];
 *   dueToday: [{ emp, open }]; stale: [{ emp, days }]
 * @returns {Array<{ emp, reasons: Array<{key, tone, rank, text}>, tone, primary }>}
 *   primary is { type: 'resolve', log } for a person with a follow-up due, else { type: 'coach', title }.
 */
export function buildNeeds(brief) {
  const map = new Map()
  const row = emp => {
    if (!map.has(emp.id)) map.set(emp.id, { emp, reasons: [], followUp: null, coachTitle: null })
    return map.get(emp.id)
  }

  // At the limit already (Critical): always first, with what put them there.
  for (const e of brief.critical || []) {
    const r = row(e)
    if (e.attColor === 'red') r.reasons.push({ key: 'crit-att', tone: 'red', rank: RANK.critical, text: `At the attendance limit: ${e.attPts} points` })
    if (e.safetyColor === 'red') r.reasons.push({ key: 'crit-saf', tone: 'red', rank: RANK.critical, text: `At the safety limit: ${e.maxClip} of the same clip` })
    r.coachTitle ||= `Critical: conversation with ${e.name}`
  }
  for (const x of brief.followUps || []) {
    const r = row(x.emp)
    const late = x.days < 0
    r.reasons.push({
      key: `fu-${x.log.id}`, tone: late ? 'red' : 'yellow', rank: late ? RANK.followLate : RANK.followDue,
      text: followUpLabel(x.days),
    })
    if (!r.followUp || x.days < r.followUp.days) r.followUp = x
  }
  for (const e of brief.nearLimit || []) {
    const r = row(e)
    e.risk.forEach((note, i) => r.reasons.push({ key: `near-${i}`, tone: 'red', rank: RANK.nearLimit, text: shortRisk(note) }))
    r.coachTitle ||= `Warning conversation with ${e.name}`
  }
  for (const e of brief.missedTasks || []) {
    const r = row(e)
    r.reasons.push({ key: 'missed', tone: 'red', rank: RANK.missed, text: `${plural(e.tasks.missed30, 'missed task')} this month` })
    r.coachTitle ||= `Missed tasks with ${e.name}`
  }
  for (const x of brief.stale || []) {
    const r = row(x.emp)
    r.reasons.push(x.days === null
      ? { key: 'stale', tone: 'yellow', rank: RANK.never, text: 'Never had a 1-on-1' }
      : { key: 'stale', tone: 'yellow', rank: RANK.stale, text: `No 1-on-1 in ${x.days} days` })
  }
  for (const x of brief.dueToday || []) {
    const r = row(x.emp)
    r.reasons.push({ key: 'due', tone: 'blue', rank: RANK.tasksToday, text: `${plural(x.open.length, 'task')} due today` })
  }

  const rows = [...map.values()].map(r => {
    const reasons = r.reasons.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone] || a.rank - b.rank)
    return {
      emp: r.emp,
      reasons,
      tone: reasons[0].tone,
      primary: r.followUp
        ? { type: 'resolve', log: r.followUp.log, days: r.followUp.days }
        : { type: 'coach', title: r.coachTitle || undefined },
    }
  })

  return rows.sort((a, b) =>
    TONE_ORDER[a.tone] - TONE_ORDER[b.tone] ||
    a.reasons[0].rank - b.reasons[0].rank ||
    b.reasons.length - a.reasons.length ||
    (b.emp.score ?? 0) - (a.emp.score ?? 0) ||
    a.emp.name.localeCompare(b.emp.name))
}

export function headlineText(n) {
  if (n === 0) return "You're all caught up"
  return `${n} ${n === 1 ? 'person needs' : 'people need'} you today`
}
