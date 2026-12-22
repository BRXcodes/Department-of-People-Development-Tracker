import React, { useMemo } from 'react'
import { timeLabel } from '../../gauntlet/index.js'
import { buildTimeline, blockLabel } from '../../gauntlet/timeline.js'
import { teamColor, teamCode } from './gxShared.js'
import './gxv2.css'
const winClass = w => (!w ? '' : w[0] < 600 ? ' gx-win--a' : w[0] < 720 ? ' gx-win--b' : w[0] < 840 ? ' gx-win--c' : ' gx-win--d')
/**
 * One row per truck across the day (8 am to 6 pm). Drive = faded truck color, job = solid, wait = hatched, dump = orange, late jobs get a red outline.
 * Props: scenario, result (evaluate()), onPick(jobId) (tap a job block), selectedJobId, clock (replay: minutes, draws a clock line), compact.
 */
export default function Timeline({ scenario, result, onPick, selectedJobId = null, clock = null, title = 'Timeline of the day' }) {
  const tl = useMemo(() => buildTimeline(scenario, result), [scenario, result])
  const span = tl.end - tl.start
  const pct = m => `${((m - tl.start) / span) * 100}%`
  const w = (a, b) => `${((b - a) / span) * 100}%`
  const used = tl.rows.filter(r => r.blocks.length)
  return (
    <div className="gx-tl" role="group" aria-label={title}>
      <div className="gx-tl-scroll">
        <div className="gx-tl-inner" style={{ '--gx-hours': span / 60 }}>
          <div className="gx-tl-axis" aria-hidden="true">
            <span className="gx-tl-name" />
            <div className="gx-tl-track">{tl.ticks.slice(0, -1).map(t => <i key={t} style={{ left: pct(t) }}>{timeLabel(t).replace(':00', '')}</i>)}</div>
          </div>
          {used.length === 0 && <p className="gx-empty">No jobs are placed yet. Place jobs on the list view and they show up here.</p>}
          {used.map(r => {
            const color = teamColor(scenario, r.teamId)
            const team = scenario.teams.find(t => t.id === r.teamId)
            return (
              <div className="gx-tl-row" key={r.teamId} style={{ '--gx-team': color }}>
                <span className="gx-tl-name"><b>{teamCode(team)}</b><small>{r.finish ? timeLabel(r.finish) : ''}</small></span>
                <div className="gx-tl-track">
                  {r.blocks.filter(b => b.kind === 'service' && b.window).map((b, i) => (
                    <i key={'w' + i} className={'gx-tl-band' + winClass(b.window)} style={{ left: pct(Math.max(tl.start, b.window[0])), width: w(Math.max(tl.start, b.window[0]), Math.min(tl.end, b.window[1])) }} aria-hidden="true" />
                  ))}
                  <i className="gx-tl-ot" style={{ left: pct(tl.shiftEnd), width: w(tl.shiftEnd, tl.end) }} aria-hidden="true" />
                  {r.blocks.map((b, i) => {
                    const label = blockLabel(r, b, timeLabel)
                    const style = { left: pct(b.from), width: w(b.from, b.to) }
                    if (b.kind === 'service') {
                      const sel = selectedJobId === b.jobId
                      const cls = 'gx-tl-b gx-tl-b--job' + (b.late > 0 ? ' is-late' : '') + (sel ? ' is-sel' : '')
                      return onPick
                        ? <button type="button" key={i} className={cls} style={style} aria-label={label} onClick={() => onPick(b.jobId)}><span>{b.city}</span>{b.late > 0 && <em>{b.late} late</em>}</button>
                        : <div key={i} className={cls} style={style} role="img" aria-label={label}><span>{b.city}</span>{b.late > 0 && <em>{b.late} late</em>}</div>
                    }
                    return <div key={i} className={'gx-tl-b gx-tl-b--' + b.kind} style={style} role="img" aria-label={label}>{b.kind === 'wait' && b.to - b.from >= 12 ? <span>wait {b.to - b.from}</span> : b.kind === 'dump' ? <span aria-hidden="true">♦</span> : null}</div>
                  })}
                  {r.marks.map((m, i) => <i key={'m' + i} className="gx-tl-mid" style={{ left: pct(m.at) }} aria-hidden="true">♦</i>)}
                </div>
              </div>
            )
          })}
          <i className="gx-tl-shift" style={{ '--x-n': (tl.shiftEnd - tl.start) / span }} aria-hidden="true"><small>6 pm</small></i>
          {clock != null && <i className="gx-tl-clock" style={{ '--x-n': (Math.min(tl.end, Math.max(tl.start, clock)) - tl.start) / span }} aria-hidden="true" />}
        </div>
      </div>
      <p className="gx-tl-key" aria-hidden="true"><span><i className="k-drive" />Drive</span><span><i className="k-job" />Job</span><span><i className="k-wait" />Wait</span><span><i className="k-dump" />Dump</span><span><i className="k-late" />Late</span></p>
    </div>
  )
}
