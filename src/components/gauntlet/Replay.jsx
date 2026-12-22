import React, { useEffect, useMemo, useRef, useState } from 'react'
import { timeLabel } from '../../gauntlet/index.js'
import { buildTimeline, stepTimes, progressAt } from '../../gauntlet/timeline.js'
import GMap from './GMap.jsx'
import Timeline from './Timeline.jsx'
import './gxv2.css'
const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
/**
 * Results replay: a day clock you can drag, play (1x / 4x) or step through, over the timeline and the map.
 * Props: scenario, result (your day), bestResult (optional: toggle to the best plan), frozen, pinJobId.
 */
export default function Replay({ scenario, result, bestResult = null, frozen = null, pinJobId = null, bestLabel = 'Best plan' }) {
  const [which, setWhich] = useState('you')
  const res = which === 'best' && bestResult ? bestResult : result
  const tl = useMemo(() => buildTimeline(scenario, res), [scenario, res])
  const steps = useMemo(() => stepTimes(tl), [tl])
  const [clock, setClock] = useState(tl.end)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const clockRef = useRef(clock)
  clockRef.current = clock
  useEffect(() => { setClock(tl.end); setPlaying(false) }, [tl.end, which])
  useEffect(() => {
    if (!playing) return
    const id = setInterval(() => {
      const next = clockRef.current + 4 * speed
      if (next >= tl.end) { setClock(tl.end); setPlaying(false) } else setClock(next)
    }, 50)
    return () => clearInterval(id)
  }, [playing, speed, tl.end])
  const play = () => { if (clock >= tl.end) setClock(tl.start); setPlaying(p => !p) }
  const prev = () => { setPlaying(false); const p = [...steps].reverse().find(t => t < clock); setClock(p ?? tl.start) }
  const next = () => { setPlaying(false); const n = steps.find(t => t > clock); setClock(n ?? tl.end) }
  const { done, now } = progressAt(tl, clock)
  const total = tl.rows.reduce((n, r) => n + r.blocks.filter(b => b.kind === 'service').length, 0)
  return (
    <div className="gx-replay">
      {bestResult && (
        <div className="gx-seg" role="group" aria-label="Which plan to replay">
          <button type="button" aria-pressed={which === 'you'} onClick={() => setWhich('you')}>Your day</button>
          <button type="button" aria-pressed={which === 'best'} onClick={() => setWhich('best')}>{bestLabel}</button>
        </div>
      )}
      <div className="gx-replay-bar">
        {!reduced() && <button type="button" className="gx-btn gx-btn--primary" onClick={play} aria-label={playing ? 'Pause' : 'Play the day'}>{playing ? 'Pause' : 'Play'}</button>}
        <button type="button" className="gx-btn" onClick={prev} aria-label="Previous stop">‹ Prev</button>
        <button type="button" className="gx-btn" onClick={next} aria-label="Next stop">Next ›</button>
        {!reduced() && <button type="button" className="gx-btn gx-btn--ghost" aria-pressed={speed === 4} onClick={() => setSpeed(s => (s === 1 ? 4 : 1))}>{speed}x</button>}
        <output className="gx-replay-clock" aria-live="off">{timeLabel(Math.round(clock))}</output>
      </div>
      <input type="range" className="gx-replay-range" min={tl.start} max={tl.end} step="1" value={Math.round(clock)} onChange={e => { setPlaying(false); setClock(Number(e.target.value)) }}
        aria-label="Time of day" aria-valuetext={`${timeLabel(Math.round(clock))}, ${done.size} of ${total} jobs done`} />
      <p className="gx-sub" role="status">{done.size} of {total} jobs done{now.size ? `, ${now.size} in progress` : ''}</p>
      <Timeline scenario={scenario} result={res} clock={clock} title={which === 'best' ? `${bestLabel} timeline` : 'Your timeline'} />
      <GMap scenario={scenario} result={res} size="large" frozen={frozen} pinJobId={pinJobId} replay={{ clock, timeline: tl }} title={which === 'best' ? `${bestLabel} map` : 'Your map'} />
    </div>
  )
}
