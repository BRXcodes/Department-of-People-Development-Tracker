// "Today" strip at the top of HQ. Pure: give it what was loaded, get four tiles back.
import { denverWall } from './dates.js'
import { downByTruck, latestByTruck, latestUpdateByTruck, currentStatus, reportFlags, daysAgo } from './eodLogic.js'
import { workingPeople, offCount, dayStr, addDays } from './dayPlanLogic.js'
import { truckNumber } from './fleetLogic.js'

export const REPORT_HISTORY_DAYS = 10 // a truck with no report in this window is treated as a spare, not "missing"
export const TOMORROW_AFTER_HOUR = 14

const label = t => {
  const n = truckNumber(t.name)
  return n === Infinity ? String(t.name) : `T${n}`
}
const list = (trucks, max = 4) => {
  const names = trucks.map(label)
  return names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} +${names.length - max}`
}

// Which day the crew tile is about: today, or tomorrow after 2 pm.
export function crewDay(now = denverWall()) {
  const today = dayStr(now)
  return { today, tomorrow: addDays(today, 1), showTomorrow: now.getHours() >= TOMORROW_AFTER_HOUR }
}

/**
 * @param trucks   [{ id, name }] members of the Trucks team
 * @param tasks    fleet issues { memberId, down, resolved_at, name }
 * @param reports  recent eod_reports (null = could not load: tiles 2 and 3 are hidden)
 * @param updates  eod_status_updates (null = table missing: ignored)
 * @param day      result of loadDay(date) for the day to show (null = could not load: crew tile hidden)
 * @returns tiles [{ key, tone, big, sub, go }] (a tile whose data is missing is left out)
 */
export function buildToday({ trucks = [], tasks = [], reports = null, updates = null, day = null, dayDate = null, now = Date.now() } = {}) {
  const tiles = []
  const down = downByTruck(tasks)
  const downTrucks = trucks.filter(t => down[t.id])
  tiles.push(downTrucks.length
    ? { key: 'down', tone: 'red', big: `${downTrucks.length} down`, sub: list(downTrucks), go: 'fleet' }
    : { key: 'down', tone: 'green', big: 'All drivable', sub: trucks.length ? `${trucks.length} trucks` : '', go: 'fleet' })

  if (reports && reports.length) { // no report in the window at all: nothing to compare against, hide these tiles
    const latest = latestByTruck(reports)
    const upd = latestUpdateByTruck(updates || [])
    const status = id => currentStatus(latest[id] || null, upd[id] || null)
    // Missing = the truck reported in the last 10 days but has nothing from yesterday or today.
    const missing = trucks.filter(t => latest[t.id] && !down[t.id] && daysAgo(status(t.id).at, now) >= 2)
    const flagged = trucks.filter(t => {
      const r = latest[t.id]
      return r && !down[t.id] && daysAgo(r.submitted_at, now) <= 1 && reportFlags(r, now).some(f => f.level === 'bad' || f.level === 'warn')
    })
    const sub = [missing.length ? `No EOD since ${missing.length === 1 ? 'two days' : 'yesterday'}: ${list(missing)}` : '', flagged.length ? `${flagged.length} ${flagged.length === 1 ? 'flag' : 'flags'}` : ''].filter(Boolean).join(' · ')
    tiles.push({ key: 'eod', tone: missing.length ? 'yellow' : 'green', big: missing.length ? `${missing.length} no EOD` : 'EODs in', sub, go: 'eod' })

    const loaded = trucks.filter(t => {
      if (down[t.id] || !latest[t.id] && !upd[t.id]) return false
      const st = status(t.id)
      return st && ((st.load === 'full' && st.dump == null) || st.load === 'partial')
    })
    tiles.push({ key: 'loaded', tone: loaded.length ? 'blue' : 'green', big: loaded.length ? `${loaded.length} loaded` : 'None loaded', sub: loaded.length ? list(loaded) : '', go: 'eod' })
  }

  if (day) {
    const date = dayDate
    const working = workingPeople(day.slc, date)
    const off = offCount(day.slc, date)
    const planned = !!day.saved
    const scen = (day.schedule || []).filter(s => s.scenario !== 'Morning Meeting').length
    const sub = [
      day.slc ? `Day Plan: ${planned ? 'saved' : 'not made'}` : '',
      scen ? `${scen} ${scen === 1 ? 'scenario' : 'scenarios'}` : '',
    ].filter(Boolean).join(' · ')
    tiles.push(day.slc
      ? { key: 'crew', tone: planned || day.planTableMissing ? 'green' : 'yellow', big: `${working.length} working`, sub: `${off} off · ${sub}`, go: 'dayplan' }
      : { key: 'crew', tone: 'muted', big: 'No schedule', sub: 'No schedule imported', go: 'slc' })
  }
  return tiles
}
