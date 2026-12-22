// People Development: who needs a scenario most, and the weekly plan. Pure logic, no React or network.
import { RES_AJS_STANDARD, cleanLeaderName } from './hqLogic.js'

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] // 0..6, same order as the SLC Calendar
export const MAX_SCENARIOS_PER_DAY = 2
export const NO_PLAN_DAYS = [6]      // no scenarios or morning meetings on Sunday
export const SCENARIOS_PER_PD = 2
export const MEETINGS_PER_PD = 1
export const MIN_RES_JOBS = 5          // fewer residential jobs than this and the month's AJS is noise
export const DROP_RATIO = 0.65         // AJS at or below 65% of the recent average = steep drop
export const JOB_COUNT_BAND = [0.6, 1.5] // "around the same job count" for a drop to count
export const COOLDOWN_DAYS = 14
export const MIN_NPS_RESPONSES = 5   // NPS from fewer surveys than this is noise

// Scenario ladder. Each step includes the ones before it.
export const SCENARIO_LADDER = ['1', '2', '3.1', '3.2', '3.3']
export const SCENARIO_INFO = {
  '1':   'Straight bid and process: volume/process check',
  '2':   'Re-establish value with Time, Space or Effort',
  '3.1': 'Priority items: close the big items for full value',
  '3.2': 'Close on a $50 coupon with an above-and-beyond deal explanation',
  '3.3': 'Call ops with all the info and close the job: everything together',
}

const pct = x => (x && typeof x.percentage === 'number' ? x.percentage : null)
const monthKey = d => String(d).slice(0, 7)
const daysInMonth = d => { const [y, m] = String(d).split('-').map(Number); return new Date(y, m, 0).getDate() }

// One person can have several rows on ops (e.g. a regular row and a "ttm" row). Combine them,
// weighting each average by the jobs behind it.
function stats(rows) {
  const sum = f => rows.reduce((t, e) => t + (f(e) || 0), 0)
  const jobs = sum(e => e.jobCount), resJobs = sum(e => e.residentialJobCount)
  const wavg = (val, weight) => {
    const w = rows.reduce((t, e) => t + (val(e) != null ? weight(e) || 0 : 0), 0)
    return w ? rows.reduce((t, e) => t + (val(e) != null ? val(e) * (weight(e) || 0) : 0), 0) / w : null
  }
  const main = [...rows].sort((a, b) => (b.jobCount || 0) - (a.jobCount || 0))[0] || {}
  return {
    jobs, resJobs,
    resAjs: wavg(e => (typeof e.resAjs === 'number' ? e.resAjs : null), e => e.residentialJobCount),
    reviewRate: wavg(e => pct(e.googleReviews), e => e.jobCount),
    oneSixth: wavg(e => pct(e.oneSixthOrLess), e => e.jobCount),
    cancelRate: wavg(e => pct(e.onsiteCancellations), e => e.jobCount),
    nps: wavg(e => (typeof e.nps === 'number' ? e.nps : null), e => e.npsResponseCount),
    npsResponses: sum(e => e.npsResponseCount),
    title: main.title || '',
    role: main.roleCode || '',
    name: cleanLeaderName(main.firstName, main.lastName),
  }
}

// keyOf(entry) -> the person's id (e.g. their Attendance id), or null to skip unlinked rows.
// snapshots: leaderboard_snapshots rows. Returns { months: ['2026-07', ...] oldest first, current: {key, asOf, fraction} | null,
// people: { [sid]: { sid, name, title, history: { [monthKey]: stats }, current: stats | null } } }
export function buildHistory(snapshots, keyOf = e => e.serviceResourceId || cleanLeaderName(e.firstName, e.lastName)) {
  const newest = {} // monthKey -> snapshot (completed months)
  let current = null
  for (const s of snapshots) {
    if (s.period === 'this_month') {
      if (!current || Date.parse(s.captured_at) > Date.parse(current.captured_at)) current = s
    } else {
      const k = monthKey(s.period_date)
      if (!newest[k] || Date.parse(s.captured_at) > Date.parse(newest[k].captured_at)) newest[k] = s
    }
  }
  // A "this_month" capture from an earlier month is really that month's final picture.
  if (current && newest[monthKey(current.period_date)]) current = null
  const months = Object.keys(newest).sort()
  const people = {}
  const group = entries => {
    const g = {}
    for (const e of entries || []) { const k = keyOf(e); if (k) (g[k] ||= []).push(e) }
    return g
  }
  const touch = (k, s) => (people[k] ||= { sid: k, name: s.name, title: s.title, role: s.role, history: {}, current: null })
  for (const m of months) for (const [k, rows] of Object.entries(group(newest[m].entries))) { const s = stats(rows); touch(k, s).history[m] = s }
  let cur = null
  if (current) {
    const day = Number(String(current.period_date).slice(8, 10)) || 1
    cur = { key: monthKey(current.period_date), asOf: current.period_date, fraction: Math.min(1, day / daysInMonth(current.period_date)) }
    for (const [k, rows] of Object.entries(group(current.entries))) { const s = stats(rows); const p = touch(k, s); p.current = s; p.title = s.title || p.title; p.role = s.role || p.role; p.name = s.name || p.name }
  }
  return { months, current: cur, people }
}

// Team quartiles for a metric over people with enough jobs in a period.
function quartiles(values) {
  const v = values.filter(x => typeof x === 'number').sort((a, b) => a - b)
  if (v.length < 4) return null
  const q = p => v[Math.min(v.length - 1, Math.floor(p * (v.length - 1)))]
  return { q1: q(0.25), median: q(0.5), q3: q(0.75) }
}

export function teamBenchmarks(hist) {
  const rows = Object.values(hist.people).map(p => p.current && p.current.resJobs >= MIN_RES_JOBS ? p.current : p.history[hist.months.at(-1)]).filter(s => s && s.resJobs >= MIN_RES_JOBS)
  return {
    oneSixth: quartiles(rows.map(r => r.oneSixth)),
    reviewRate: quartiles(rows.map(r => r.reviewRate)),
    cancelRate: quartiles(rows.map(r => r.cancelRate)),
    nps: quartiles(rows.filter(r => r.npsResponses >= MIN_NPS_RESPONSES).map(r => r.nps)),
    jobs: quartiles(rows.map(r => r.jobs)),
  }
}

const money = n => `$${Math.round(n)}`
const ladderNext = s => SCENARIO_LADDER[Math.min(SCENARIO_LADDER.length - 1, SCENARIO_LADDER.indexOf(s) + 1)]

// Managers are not scenario trainees (they stay in the ranked list, tagged, but are never auto-scheduled).
export const MANAGER_TITLE = /manager|owner|director/i
export const isManagerTitle = title => MANAGER_TITLE.test(String(title || ''))
// Leaderboard roleCode: CEL = Crew, CSL = Crew Lead, SSL = Senior. The code is the source of truth;
// the title is only used when a row has no code.
export const CREW_ROLES = ['CEL', 'CSL', 'SSL']
export function isCrewPerson(person) {
  if (isManagerTitle(person.title)) return false
  if (person.role) return CREW_ROLES.includes(String(person.role).toUpperCase())
  return /crew leader|wingman|\bcel\b/i.test(person.title || '')
}
// Score one person. lastScenario: { date, scenario, outcome? } of their most recent scenario that really
// happened (see lastScenarioFor), or null. outcome: 'closed' | 'better' | 'stuck' | 'done' | null.
export function focusFor(person, hist, bench, lastScenario = null, today = new Date()) {
  const completed = hist.months.map(k => ({ k, s: person.history[k] })).filter(x => x.s && x.s.resJobs >= MIN_RES_JOBS && x.s.resAjs != null)
  const cur = person.current && person.current.resJobs >= MIN_RES_JOBS && person.current.resAjs != null ? person.current : null
  const latest = cur || completed.at(-1)?.s || null
  const redFlags = [], issues = []
  let score = 0

  // Red flag 1: below standard several completed months in a row (current month joins the streak if it's low too).
  let streak = 0
  for (let i = completed.length - 1; i >= 0 && completed[i].s.resAjs < RES_AJS_STANDARD; i--) streak++
  if (streak >= 2 && (!cur || cur.resAjs < RES_AJS_STANDARD)) {
    const vals = completed.slice(-streak).map(x => money(x.s.resAjs))
    if (cur) vals.push(`${money(cur.resAjs)} so far`)
    redFlags.push({ key: 'streak', text: `Below $${RES_AJS_STANDARD} res AJS ${streak + (cur ? 1 : 0)} months running (${vals.join(', ')})` })
    score += 100 + streak * 10
  }

  // Red flag 2: steep drop at about the same job count. Compare this month (or last month, early in a month).
  const dropCheck = (now, nowJobs, before) => {
    if (!before.length) return null
    const avgAjs = before.reduce((t, x) => t + x.s.resAjs, 0) / before.length
    const avgJobs = before.reduce((t, x) => t + x.s.resJobs, 0) / before.length
    const ratio = now.resAjs / avgAjs
    const jobRatio = nowJobs / avgJobs
    if (avgAjs >= RES_AJS_STANDARD * 0.8 && ratio <= DROP_RATIO && jobRatio >= JOB_COUNT_BAND[0] && jobRatio <= JOB_COUNT_BAND[1]) {
      return { ratio, avgAjs, avgJobs, nowJobs }
    }
    return null
  }
  let drop = null, dropWhen = ''
  if (cur) {
    drop = dropCheck(cur, cur.resJobs / (hist.current?.fraction || 1), completed.slice(-3))
    dropWhen = 'this month'
  }
  if (!drop && completed.length >= 2) {
    const last = completed.at(-1)
    drop = dropCheck(last.s, last.s.resJobs, completed.slice(-4, -1))
    dropWhen = 'last month'
  }
  if (drop) {
    const nowAjs = drop.ratio * drop.avgAjs
    redFlags.push({ key: 'drop', text: `Res AJS fell from ${money(drop.avgAjs)} avg to ${money(nowAjs)} ${dropWhen} (${Math.round(drop.nowJobs)} jobs vs ${Math.round(drop.avgJobs)} usual)` })
    score += 100 + Math.round((1 - drop.ratio) * 100)
  }

  // Other measurements, each pointing at a different problem.
  if (latest) {
    if (!redFlags.length && latest.resAjs < RES_AJS_STANDARD) {
      issues.push({ key: 'ajs', text: `Res AJS ${money(latest.resAjs)}, ${money(RES_AJS_STANDARD - latest.resAjs)} under $${RES_AJS_STANDARD}`, scenario: '3.1' })
      score += Math.round(((RES_AJS_STANDARD - latest.resAjs) / RES_AJS_STANDARD) * 60) + 10
    }
    if (bench.oneSixth && latest.oneSixth != null && latest.oneSixth > bench.oneSixth.q3) {
      issues.push({ key: 'onesixth', text: `${Math.round(latest.oneSixth * 100)}% of jobs are 1/6 or less (team ${Math.round(bench.oneSixth.median * 100)}%): rushing small jobs`, scenario: '2' })
      score += 25
    }
    if (bench.cancelRate && latest.cancelRate != null && latest.cancelRate > bench.cancelRate.q3 && latest.cancelRate > 0) {
      issues.push({ key: 'cancels', text: `${Math.round(latest.cancelRate * 100)}% onsite cancellations (team ${Math.round(bench.cancelRate.median * 100)}%): not closing`, scenario: '3.2' })
      score += 25
    }
    if (bench.reviewRate && latest.reviewRate != null && latest.reviewRate < bench.reviewRate.q1) {
      issues.push({ key: 'reviews', text: `Reviews on ${Math.round(latest.reviewRate * 100)}% of jobs (team ${Math.round(bench.reviewRate.median * 100)}%): not asking`, scenario: null })
      score += 20
    }
    if (bench.nps && latest.nps != null && latest.npsResponses >= MIN_NPS_RESPONSES && latest.nps < bench.nps.q1) {
      issues.push({ key: 'nps', text: `NPS ${Math.round(latest.nps * 100)} (team ${Math.round(bench.nps.median * 100)})`, scenario: null })
      score += 10
    }
    const jobsNow = cur ? cur.jobs / (hist.current?.fraction || 1) : latest.jobs
    if (bench.jobs && jobsNow < bench.jobs.q1) {
      issues.push({ key: 'volume', text: `${Math.round(jobsNow)} jobs${cur ? ' (projected)' : ''} vs team ${bench.jobs.median}: volume/process`, scenario: '1' })
      score += 15
    }
  }

  // Suggested scenario: from the biggest problem, stepping up the ladder if they just had that one.
  let suggested = redFlags.length ? (issues.find(i => i.key === 'onesixth') ? '2' : '3.1') : issues.find(i => i.scenario)?.scenario || '3.3'
  let daysSince = null
  if (lastScenario?.date) {
    daysSince = Math.floor((today - new Date(lastScenario.date + 'T12:00:00')) / 86400000)
    // Stuck = the same problem again, so repeat the scenario (and keep them near the top). Anything else steps up.
    const stuck = lastScenario.outcome === 'stuck'
    if (!stuck && daysSince >= 0 && daysSince <= 30 && lastScenario.scenario === suggested) suggested = ladderNext(suggested)
    if (stuck) { if (daysSince >= 0 && daysSince < 7) score *= 0.5 }
    else if (daysSince >= 0 && daysSince < 7) score *= 0.2
    else if (daysSince >= 0 && daysSince < COOLDOWN_DAYS) score *= 0.5
  }

  const isManager = isManagerTitle(person.title)
  const tier = redFlags.length ? 0 : isCrewPerson(person) ? 1 : 2
  return {
    sid: person.sid, name: person.name, title: person.title, role: person.role || '', isManager, tier, score: Math.round(score),
    redFlags, issues, suggested, daysSince, lastScenario,
    trend: hist.months.map(k => ({ k, ajs: person.history[k]?.resAjs ?? null, jobs: person.history[k]?.resJobs ?? 0 }))
      .concat(cur ? [{ k: hist.current.key, ajs: cur.resAjs, jobs: cur.resJobs, partial: true }] : []),
    hasData: !!latest,
  }
}

export function rankFocus(list) {
  return [...list].filter(f => f.hasData).sort((a, b) => a.tier - b.tier || b.score - a.score || a.name.localeCompare(b.name))
}

// ---------- weekly plan ----------
const pad = n => String(n).padStart(2, '0')
export const dayStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

// The week to plan: next week from Friday on, otherwise this week. Returns the Monday.
export function defaultPlanWeek(today = new Date()) {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const dow = (d.getDay() + 6) % 7 // 0 = Mon
  d.setDate(d.getDate() - dow + (dow >= 4 ? 7 : 0))
  return d
}
export function weekDates(monday) {
  return Array.from({ length: 7 }, (_, i) => { const d = new Date(monday); d.setDate(monday.getDate() + i); return dayStr(d) })
}

// works(attId, dayIdx) -> true | false | null (null = not on the schedule; treated as available)
// roster: [{ id, attId, name, daysOff:[idx], priority }]
// candidates: ranked focus entries with attId
// existing: scenario_schedule rows already in this week [{ date, scenario, member_id, pdRosterId }]
export function planWeek({ roster, candidates, works, dates, existing = [], todayStr = null }) {
  const active = roster.filter(r => r.active !== false)
  const pdAtt = new Set(active.map(r => r.attId))
  const isOpen = idx => !NO_PLAN_DAYS.includes(idx) && (!todayStr || dates[idx] >= todayStr)
  const pdWorks = (r, idx) => !r.daysOff.includes(idx) && isOpen(idx)
  // (isOpen also covers the morning meetings below, since they use pdWorks)

  const perDay = dates.map(d => existing.filter(e => e.date === d && e.scenario !== 'Morning Meeting').length)
  const meetingDay = dates.map(d => existing.some(e => e.date === d && e.scenario === 'Morning Meeting'))
  const pdBusy = new Set(existing.filter(e => e.pdRosterId).map(e => `${e.pdRosterId}|${e.date}`))
  const scen = Object.fromEntries(active.map(r => [r.id, existing.filter(e => e.pdRosterId === r.id && e.scenario !== 'Morning Meeting').length]))
  const meet = Object.fromEntries(active.map(r => [r.id, existing.filter(e => e.pdRosterId === r.id && e.scenario === 'Morning Meeting').length]))
  const trainedThisWeek = new Set(existing.filter(e => e.scenario !== 'Morning Meeting').map(e => e.member_id))

  const scenarios = [], meetings = [], skipped = []
  const groups = [active.filter(r => r.priority !== 'support'), active.filter(r => r.priority === 'support')]

  for (const group of groups) {
    for (const c of candidates) {
      if (group.every(r => scen[r.id] >= SCENARIOS_PER_PD)) break
      if (!c.attId || c.isManager || pdAtt.has(c.attId) || trainedThisWeek.has(c.attId)) continue
      // Best slot: PD member with the fewest so far, on the least-busy day both of them work.
      let best = null
      for (const r of group) {
        if (scen[r.id] >= SCENARIOS_PER_PD) continue
        for (let idx = 0; idx < 7; idx++) {
          if (!pdWorks(r, idx) || perDay[idx] >= MAX_SCENARIOS_PER_DAY || pdBusy.has(`${r.id}|${dates[idx]}`)) continue
          if (works(c.attId, idx) === false) continue
          const cost = scen[r.id] * 10 + perDay[idx] * 3 + idx * 0.1
          if (!best || cost < best.cost) best = { r, idx, cost }
        }
      }
      if (!best) { if (c.tier === 0) skipped.push({ name: c.name, why: 'no day that works for them and a PD member with an open slot' }); continue }
      const date = dates[best.idx]
      scenarios.push({ date, dayIdx: best.idx, pd: best.r, trainee: c, scenario: c.suggested })
      scen[best.r.id]++; perDay[best.idx]++; pdBusy.add(`${best.r.id}|${date}`); trainedThisWeek.add(c.attId)
    }
  }

  // Morning Meetings: one per PD member, one meeting a day. Core members pick first.
  for (const r of [...groups[0], ...groups[1]]) {
    while (meet[r.id] < MEETINGS_PER_PD) {
      let pick = -1
      for (let idx = 0; idx < 7; idx++) {
        if (!pdWorks(r, idx) || meetingDay[idx]) continue
        if (pick === -1 || (pdBusy.has(`${r.id}|${dates[pick]}`) && !pdBusy.has(`${r.id}|${dates[idx]}`))) pick = idx
      }
      if (pick === -1) break
      meetings.push({ date: dates[pick], dayIdx: pick, pd: r })
      meetingDay[pick] = true; meet[r.id]++
    }
  }

  const short = active.map(r => ({
    pd: r,
    scenariosMissing: Math.max(0, SCENARIOS_PER_PD - scen[r.id]),
    meetingsMissing: Math.max(0, MEETINGS_PER_PD - meet[r.id]),
  })).filter(x => x.scenariosMissing || x.meetingsMissing)

  return { scenarios, meetings, short, skipped }
}

// ---------- discard a week ----------
// Tasks the planner or the Scenarios tab put on the People Development board.
export const PD_TASK_NAME = /^(Scenario\s|BTL\b|Raffle BTL|Morning Meeting)/
// What "Discard week" removes for the week dates[0]..dates[6]:
// scenario_schedule rows (scenarios + morning meetings), their tasks on the PD board
// (only tasks whose days all fall in that week), and Day Planner days that have teams.
export function weekPlanItems({ schedule, tasks, dayPlans, boardIds, dates }) {
  const from = dates[0], to = dates[6]
  const inWeek = d => d >= from && d <= to
  const board = new Set(boardIds)
  return {
    schedule: (schedule || []).filter(s => inWeek(s.date)),
    tasks: (tasks || []).filter(t => board.has(t.memberId) && PD_TASK_NAME.test(t.name || '') && (t.days || []).length > 0 && t.days.every(inWeek)),
    dayPlans: (dayPlans || []).filter(p => inWeek(String(p.day).slice(0, 10)) && (p.plan?.routes || []).length > 0),
  }
}

// ---------- which past scenarios really happened ----------
export const OUTCOMES = ['closed', 'better', 'stuck', 'no_show']
export const OUTCOME_LABEL = { closed: 'Closed it', better: 'Better', stuck: 'Still stuck', no_show: "Didn't happen", done: 'Done' }
// The PD-board task status ('done' | 'missed' | undefined) for a scheduled scenario, or 'none' when its task is gone
// (New Week clears finished tasks, so a missing task says nothing). board = [{ memberId, name, days, completions }].
export function taskStatusFor(row, boardTasks, traineeName, label) {
  const ids = [row.assignee_id, row.assignee2_id].filter(Boolean)
  const t = boardTasks.find(x => ids.includes(x.memberId) && (x.days || []).length === 1 && x.days[0] === row.date
    && String(x.name || '').startsWith(label) && (!traineeName || String(x.name).includes(traineeName)))
  return t ? (t.completions?.[row.date] || 'open') : 'none'
}
// Does a past scenario row count for cooldown and the ladder?
//  - the manager's answer wins: no_show never counts, closed / better / stuck count;
//  - without an answer: a task that was checked off counts, a task still open or marked missed does not,
//    and a task that no longer exists (board was cleared) counts, because we can't tell.
export function countedScenario(row, result, status) {
  if (result?.outcome) return result.outcome === 'no_show' ? null : { date: row.date, scenario: row.scenario, outcome: result.outcome }
  if (status === 'done') return { date: row.date, scenario: row.scenario, outcome: 'done' }
  if (status === 'none') return { date: row.date, scenario: row.scenario, outcome: null }
  return null
}
// Latest counted scenario for one trainee. rows: scenario_schedule rows; resultOf(row) -> result | undefined;
// statusOf(row) -> task status. Only rows dated today or earlier are considered.
export function lastScenarioFor(attId, rows, resultOf, statusOf, todayStr) {
  return rows
    .filter(r => r.member_id === attId && r.scenario !== 'Morning Meeting' && r.date <= todayStr)
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(r => countedScenario(r, resultOf(r), statusOf(r)))
    .find(Boolean) || null
}
// ---------- SLC schedule for the planned week ----------
// slcWeeks: slc_schedule rows, newest first. Only the row for exactly this Monday counts; never another week.
export function pickSlcWeek(slcWeeks, monday) {
  return (slcWeeks || []).find(w => String(w.week_start).slice(0, 10) === monday) || null
}
// ---------- before / after ----------
const addDaysStr = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10) }
// For each past scenario of one person: res AJS in the last full month before it vs. the first full month that
// starts more than 3 days after it (or this month so far, marked partial, when it has enough jobs).
// Shows "next month", never proof that the scenario caused it. afterAjs null = too early.
export function scenarioImpact(person, hist, rows) {
  const ok = s => s && s.resJobs >= MIN_RES_JOBS && s.resAjs != null
  const out = []
  for (const r of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
    const dm = monthKey(r.date)
    const before = [...hist.months].reverse().find(m => m < dm && ok(person.history[m]))
    let afterKey = hist.months.find(m => `${m}-01` > addDaysStr(r.date, 3) && ok(person.history[m]))
    let partial = false, afterS = afterKey ? person.history[afterKey] : null
    if (!afterS && hist.current && `${hist.current.key}-01` > addDaysStr(r.date, 3) && ok(person.current)) { afterKey = hist.current.key; afterS = person.current; partial = true }
    const beforeAjs = before ? person.history[before].resAjs : null
    const afterAjs = afterS ? afterS.resAjs : null
    out.push({
      date: r.date, scenario: r.scenario, beforeMonth: before || null, beforeAjs, afterMonth: afterKey || null, afterAjs, partial,
      delta: beforeAjs != null && afterAjs != null ? afterAjs - beforeAjs : null,
    })
  }
  return out
}
// Team tile: of the scenarios that have a before and an after, how many improved and by how much on average.
export function teamImpact(items) {
  const done = items.filter(i => i.delta != null)
  return { n: done.length, improved: done.filter(i => i.delta > 0).length, avg: done.length ? done.reduce((t, i) => t + i.delta, 0) / done.length : 0 }
}

// Name on the SLC schedule -> works(dayIdx). "Tohi Heimuli" there is "Tohi Heimulli" on Attendance,
// so match full name first, then first name + first 4 letters of the last name.
export function slcLookup(slc, attMembers) {
  const norm = s => String(s).trim().toLowerCase().replace(/\s+/g, ' ')
  const rows = (slc?.data || []).map(r => ({ n: norm(r.name), shifts: r.shifts || [] }))
  const byAtt = {}
  for (const a of attMembers) {
    const n = norm(a.name)
    const [f, ...rest] = n.split(' ')
    const l = rest.join(' ')
    let row = rows.find(r => r.n === n)
    if (!row && l.length >= 4) {
      const near = rows.filter(r => { const [rf, ...rr] = r.n.split(' '); return rf === f && rr.join(' ').slice(0, 4) === l.slice(0, 4) })
      if (near.length === 1) row = near[0]
    }
    if (row) byAtt[a.id] = row.shifts
  }
  return (attId, idx) => (byAtt[attId] ? !!byAtt[attId][idx] : null)
}

// Scenarios and morning meetings remind the PD member at 6 AM (Salt Lake time) on the day.
export const PD_REMINDER = '06:00'
