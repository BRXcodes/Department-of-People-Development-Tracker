// Pure helper for the HQ "Needs you today" list. No React, no network.
// Merges the per-topic brief lists into one row per person, with reasons ranked by severity.

export function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many ?? `${one}s`}`
}

// Lower rank = more urgent. Red reasons come first, then yellow, then blue (informational).
const RANK = { critical: -1, followLate: 0, nearLimit: 1, missed: 2, never: 3, followDue: 4, stale: 5, pd: 5.5, tasksToday: 6 }
const TONE_ORDER = { red: 0, yellow: 1, blue: 2 }
// Only these reasons make a person "need you today". Everything else is a check-in: worth a look, not an alarm.
export const MAX_STALE_PER_DAY = 3
export const STALE_DAYS = { yellow: 30, red: 14 }
const isUrgentReason = r => r.key.startsWith('crit-') || r.key.startsWith('fu-')
// Who is overdue for a 1-on-1: yellow after 30 days, red after 14, never = always. Longest gap first, red before yellow.
// emps need { color, lastCoaching (YYYY-MM-DD or null) }; daysSinceFn turns a date into whole days.
export function staleList(emps, daysSinceFn) {
  return emps
    .filter(e => e.color === 'yellow' || e.color === 'red')
    .map(e => ({ emp: e, days: e.lastCoaching ? daysSinceFn(e.lastCoaching) : null }))
    .filter(x => x.days === null || x.days >= STALE_DAYS[x.emp.color])
    .sort((a, b) => (a.emp.color === 'red' ? 0 : 1) - (b.emp.color === 'red' ? 0 : 1) || (b.days ?? 9999) - (a.days ?? 9999))
}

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
  for (const x of (brief.stale || []).slice(0, MAX_STALE_PER_DAY)) {
    const r = row(x.emp)
    r.reasons.push(x.days === null
      ? { key: 'stale', tone: 'yellow', rank: RANK.never, text: 'Never had a 1-on-1' }
      : { key: 'stale', tone: 'yellow', rank: RANK.stale, text: `No 1-on-1 in ${x.days} days` })
  }
  for (const x of brief.pdFlags || []) {
    const r = row(x.emp)
    r.reasons.push({ key: 'pd', tone: 'yellow', rank: RANK.pd, text: x.text })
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
      urgent: reasons.some(isUrgentReason),
      primary: r.followUp
        ? { type: 'resolve', log: r.followUp.log, days: r.followUp.days }
        : { type: 'coach', title: r.coachTitle || undefined },
    }
  })

  return rows.sort((a, b) =>
    (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) ||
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

// Split the merged list into what must be handled today and what is a check-in.
export function splitNeeds(rows) {
  return { urgent: rows.filter(r => r.urgent), checkin: rows.filter(r => !r.urgent) }
}
// Hero text from the split: { title, sub }.
export function headlineParts({ urgent, checkin }) {
  const u = urgent.length, c = checkin.length
  const ci = `${c} ${c === 1 ? 'check-in' : 'check-ins'}`
  if (u === 0 && c === 0) return { title: headlineText(0), sub: '' }
  if (u === 0) return { title: 'Nothing urgent', sub: `${ci} if you have time` }
  return { title: headlineText(u), sub: c ? `plus ${ci}` : '' }
}
