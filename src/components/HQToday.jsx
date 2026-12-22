import React, { useEffect, useMemo, useState } from 'react'
import { buildToday, crewDay, REPORT_HISTORY_DAYS } from '../hqToday'
import { fetchRecentReports, fetchStatusUpdates } from '../eodData'
import { loadDay } from '../dayPlanData'

// One-glance operations strip: trucks down, EODs missing, loaded returns, crew today.
// Each source loads on its own. A source that fails hides its tiles; HQ never waits on this.
export default function HQToday({ board, onGoTab }) {
  const [reports, setReports] = useState(null)
  const [updates, setUpdates] = useState(null)
  const [day, setDay] = useState(null)
  const cd = useMemo(() => crewDay(), [])
  const date = cd.showTomorrow ? cd.tomorrow : cd.today
  const truckTeamId = board?.teams?.find(t => t.name === board.truckTeamName)?.id
  const trucks = useMemo(() => (board?.members || []).filter(m => m.team_id === truckTeamId), [board, truckTeamId])
  const tasks = useMemo(() => (board?.tasks || []).filter(t => trucks.some(m => m.id === t.memberId)), [board, trucks])

  useEffect(() => {
    let live = true
    fetchRecentReports(REPORT_HISTORY_DAYS).then(r => { if (live && !r.error) setReports(r.reports) }).catch(() => {})
    fetchStatusUpdates(14).then(r => { if (live) setUpdates(r.missingTable ? [] : r.updates) }).catch(() => { if (live) setUpdates([]) })
    loadDay(date).then(d => { if (live && !d.error) setDay(d) }).catch(() => {})
    return () => { live = false }
  }, [date])

  if (!truckTeamId) return null
  // Wait for updates too, so a manager's status note never shows as a missing EOD for a moment.
  const tiles = buildToday({ trucks, tasks, reports: updates ? reports : null, updates, day, dayDate: date })
  const crew = tiles.find(t => t.key === 'crew')
  if (crew) crew.big = `${crew.big}${cd.showTomorrow ? ' tomorrow' : ''}`
  return (
    <section className="hq-today" aria-label="Today">
      {tiles.map(t => (
        <button key={t.key} type="button" className={`hq-tile ${t.tone}`} onClick={() => onGoTab?.(t.go)} disabled={!onGoTab}>
          <span className="hq-tile-big">{t.big}</span>
          {t.sub && <span className="hq-tile-sub">{t.sub}</span>}
        </button>
      ))}
    </section>
  )
}
