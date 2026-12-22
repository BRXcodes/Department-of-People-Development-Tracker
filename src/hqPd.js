// People Development focus for HQ: who needs a scenario most, from the same math the PD planner uses.
import { denverWall } from './dates.js'
import { buildHistory, teamBenchmarks, focusFor, rankFocus, MIN_RES_JOBS } from './pdLogic.js'
import { linkLeaderboard, mergeLeaderEntries, leaderRow, RES_AJS_STANDARD } from './hqLogic.js'

// data: { snapshots, attMembers, schedule } as returned by loadPdData(). Returns ranked focus rows (all people with data).
export function buildPdFocus(data, today = denverWall()) {
  const { snapshots = [], attMembers = [], schedule = [] } = data || {}
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const allEntries = [...new Map(snapshots.flatMap(s => s.entries || []).map(e => [e.serviceResourceId, e])).values()]
  const { byEntry } = linkLeaderboard(allEntries, attMembers)
  const hist = buildHistory(snapshots, e => byEntry[e.serviceResourceId] || null)
  const bench = teamBenchmarks(hist)
  const nameOf = id => attMembers.find(a => a.id === id)?.name
  const lastFor = id => schedule
    .filter(s => s.member_id === id && s.scenario !== 'Morning Meeting' && s.date <= todayStr)
    .sort((a, b) => b.date.localeCompare(a.date))[0] || null
  const focus = rankFocus(Object.values(hist.people).map(p => ({
    ...focusFor(p, hist, bench, p.sid ? lastFor(p.sid) : null, today), attId: p.sid, name: nameOf(p.sid) || p.name,
  })).filter(f => f.attId))
  return { focus, hist, bench, byEntry }
}

// Rows HQ shows: the top N with a real reason (red flag or issue).
export function topFocus(focus, n = 3) {
  return focus.filter(f => f.redFlags.length || f.issues.length).slice(0, n).map(f => ({
    attId: f.attId, name: f.name, daysSince: f.daysSince, suggested: f.suggested,
    text: (f.redFlags[0] || f.issues[0]).text, red: f.redFlags.length > 0,
  }))
}

// People under the res AJS standard, ignoring anyone with fewer than MIN_RES_JOBS residential jobs.
// perfById: { attId: leaderRow }. Returns { counted, below: [{ id, perf }] } with the lowest AJS first.
export function belowAjsList(perfById) {
  const rows = Object.entries(perfById).map(([id, perf]) => ({ id, perf })).filter(x => x.perf.resJobs >= MIN_RES_JOBS && x.perf.resAjs != null)
  return { counted: rows.length, below: rows.filter(x => !x.perf.aboveStandard).sort((a, b) => a.perf.resAjs - b.perf.resAjs) }
}
export function ajsNote({ counted, below }) {
  if (!counted) return ''
  return below.length === 0
    ? `Everyone with ${MIN_RES_JOBS}+ res jobs is at or above $${RES_AJS_STANDARD} res AJS this month`
    : `${below.length} of ${counted} are under $${RES_AJS_STANDARD} res AJS this month (people with ${MIN_RES_JOBS}+ res jobs)`
}

// Leaderboard snapshot -> { attId: leaderRow }. One row per person; if two rows link to one person, the bigger one wins.
export function perfByPerson(snapshot, attMembers) {
  if (!snapshot) return {}
  const entries = mergeLeaderEntries(snapshot.entries)
  const { byEntry } = linkLeaderboard(entries, attMembers)
  const out = {}
  for (const e of entries) {
    const id = byEntry[e.serviceResourceId || `${e.firstName} ${e.lastName}`]
    if (id && (!out[id] || (e.jobCount || 0) > out[id].jobs)) out[id] = leaderRow(e)
  }
  return out
}

// Hours since a snapshot was captured; amber after this many.
export const LEADER_STALE_HOURS = 36
export const leaderIsStale = (snapshot, now = Date.now()) => !snapshot?.captured_at || now - Date.parse(snapshot.captured_at) > LEADER_STALE_HOURS * 3600000
