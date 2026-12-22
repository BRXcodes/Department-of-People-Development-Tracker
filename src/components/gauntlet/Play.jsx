import React, { useEffect, useRef, useState } from 'react'
import {
  emptyPlan, evaluate, scorePlan, coach, startCurveball, scoreCurveball, scoreDaily, timeLabel, jobWindowLabel,
} from '../../gauntlet/index.js'
import Board from './Board.jsx'
import GMap from './GMap.jsx'
import Replay from './Replay.jsx'
import { shouldShowTips, TIPS_KEY } from '../../gauntlet/tips.js'
import { useWide, teamColor, teamCode, signed, dumpLabel } from './gxShared.js'
import './Board.css'
import './gxv2.css'

const Star = ({ on, i }) => (
  <svg className={'gx-star' + (on ? ' gx-star--on' : '')} style={{ '--i': i }} viewBox="0 0 24 24" aria-hidden="true">
    <path fill="currentColor" d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z" />
  </svg>
)
const Stars = ({ n }) => (
  <div className="gx-stars" role="img" aria-label={`${n} of 3 stars`}>{[0, 1, 2].map(i => <Star key={i} i={i} on={i < n} />)}</div>
)

function RouteList({ scenario, result }) {
  return (
    <ul className="gx-routes">
      {result.teams.filter(t => t.stops.length).map(t => (
        <li key={t.teamId}><b style={{ color: teamColor(scenario, t.teamId) }}>{teamCode(scenario.teams.find(x => x.id === t.teamId))}</b>
          <span>{t.stops.map(s => (s.kind === 'dump' ? dumpLabel(s) : s.city)).join(' → ')}</span></li>
      ))}
    </ul>
  )
}

/** Your plan / Best plan maps: a toggle on phones, side by side on desktop. */
function MapPair({ scenario, left, right, leftLabel, rightLabel, frozen, pinJobId }) {
  const wide = useWide()
  const [which, setWhich] = useState('you')
  const one = (r, label, key) => (
    <div className="gx-mapres" key={key}>
      <GMap scenario={scenario} result={r} size="large" frozen={frozen} pinJobId={pinJobId} title={label} />
      <RouteList scenario={scenario} result={r} />
    </div>
  )
  return (
    <div className={'gx-mapcols' + (wide ? ' gx-mapcols--two' : '')}>
      {!wide && (
        <div className="gx-seg" role="group" aria-label="Which plan to show">
          <button type="button" aria-pressed={which === 'you'} onClick={() => setWhich('you')}>{leftLabel}</button>
          <button type="button" aria-pressed={which === 'best'} onClick={() => setWhich('best')}>{rightLabel}</button>
        </div>
      )}
      {wide ? <>{one(left, leftLabel, 'l')}{one(right, rightLabel, 'r')}</> : which === 'you' ? one(left, leftLabel, 'l') : one(right, rightLabel, 'r')}
    </div>
  )
}

/** A collapsed replay: opens on tap so the results page stays short. */
function ReplayBox({ label = 'Replay the day', ...props }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="gx-replaybox">
      <button type="button" className="gx-btn gx-btn--big gx-wide" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'Hide replay' : label}</button>
      {open && <Replay {...props} />}
    </div>
  )
}
function CopyResult({ text }) {
  const [done, setDone] = useState(false)
  if (typeof navigator === 'undefined' || !navigator.clipboard) return null
  return <button type="button" className="gx-btn gx-btn--big" onClick={() => navigator.clipboard.writeText(text).then(() => setDone(true), () => {})}>{done ? 'Copied' : 'Copy result'}</button>
}
const Coach = ({ lines }) => lines?.length ? (
  <div className="gx-coach"><h3>What to learn</h3><ol>{lines.map((l, i) => <li key={i}>{l}</li>)}</ol></div>
) : null

const seenTips = () => { try { return !!localStorage.getItem(TIPS_KEY) } catch { return true } }
/**
 * Props: scenario, best, mode, onFinish, onExit, onPlanLocked,
 *   resume ({ stage, plan, lockedPlan, curvePlan } from runStore.decodeRun: pick up a scored Daily where it stopped),
 *   onRunState(state | null) (called with the plan after every move of a scored Daily, and null when it is finished).
 */
export default function Play({ scenario, best, mode, onFinish, onExit, onPlanLocked, resume = null, onRunState = null }) {
  const isDay = scenario.kind !== 'lesson'
  const hasCurve = isDay || !!scenario.curveball   // lesson 7 trains the curveball too
  // A scored Daily reveals nothing (no best plan, no coaching) until the very end, so it can't be scouted.
  const scoredDaily = scenario.kind === 'daily' && mode === 'daily'
  const [run, setRun] = useState(0)
  const [stage, setStage] = useState(() => (resume ? (resume.stage === 'curve' ? 'curve' : 'plan') : 'intro'))
  const [round, setRound] = useState(() => {   // planning round: { plan, result, score, coach }
    if (!resume || resume.stage !== 'curve') return null
    const plan = resume.lockedPlan, result = evaluate(scenario, plan)
    return { plan, result, score: scorePlan(result.cost, best), coach: coach(scenario, plan, best) }
  })
  const [cb, setCb] = useState(() => (resume && resume.stage === 'curve' ? startCurveball(scenario, resume.lockedPlan) : null))
  const [tips] = useState(() => shouldShowTips(seenTips(), scenario, mode))
  const track = scoredDaily && run === 0 ? onRunState : null
  const [curve, setCurve] = useState(null)   // { plan, c, daily }
  const firedRef = useRef(false)
  const topRef = useRef(null)

  useEffect(() => { topRef.current?.scrollIntoView?.({ block: 'start' }) }, [stage, run])

  const restart = () => { setRound(null); setCb(null); setCurve(null); setStage('intro'); setRun(r => r + 1) }

  const lockPlan = (plan, result) => {
    const score = scorePlan(result.cost, best)
    const res = { plan, result, score, coach: coach(scenario, plan, best) }
    setRound(res)
    if (scoredDaily && run === 0) {
      onPlanLocked?.()
      const c = startCurveball(scenario, plan)
      setCb(c)
      setStage('curve')
      onRunState?.({ stage: 'curve', plan, lockedPlan: plan, curvePlan: c.plan })
    } else setStage('planRes')
    if (!hasCurve) fire({ planOver: score.over, stars: score.stars, planCost: result.cost })
  }
  const startCurve = () => { setCb(startCurveball(scenario, round.plan)); setStage('curve') }
  const lockCurve = plan => {
    const c = scoreCurveball(cb.scenario, cb.plan, plan, cb.frozen)
    onRunState?.(null)   // finished: nothing left to resume
    const daily = scoreDaily(round.score.over, c.over, best.cost)
    setCurve({ plan, c, daily })
    setStage('final')
    const t = round.result.totals || {}
    const skills = (round.coach?.items || []).map(i => i.skill).filter(Boolean)
    // plan.p = planning routes, plan.c = routes after the curveball (jobIds per truck): audit evidence saved with the score
    const routes = pl => (pl?.routes || []).map(r => r.jobIds)
    fire({
      planOver: isDay ? round.score.over : daily.totalOver, curveOver: daily.curveOver, totalOver: daily.totalOver, stars: daily.stars, planCost: round.result.cost,
      overtime: t.overtime || 0, dumps: t.dumps || 0, skills, plan: { p: routes(round.plan), c: routes(plan) },
    })
  }
  function fire(part) {
    // Lessons report every completed run (so a replay can earn the stars that unlock the next lesson); days report once.
    if (isDay && firedRef.current) return
    firedRef.current = true
    const summary = {
      mode, kind: scenario.kind, seed: scenario.seed, bestCost: best.cost, ...part,
      ...(scenario.kind === 'daily' ? { day: String(scenario.seed).replace(/^daily-/, '') } : {}),
      ...(!isDay ? { lessonN: scenario.lesson?.n, pass: scenario.lesson?.pass } : {}),
    }
    onFinish?.(summary)
  }

  const title = scenario.lesson ? scenario.lesson.title : scenario.title
  const eyebrow = scenario.lesson ? `Lesson ${scenario.lesson.n}` : scenario.kind === 'daily' ? 'Daily Day' : 'Practice day'
  const jobsN = scenario.jobs.length
  const top = (
    <div className="gx-play-top" ref={topRef}>
      <button type="button" className="gx-btn gx-btn--ghost" onClick={() => onExit?.()}>← Back</button>
      <span className="gx-eyebrow">{eyebrow}</span>
    </div>
  )

  if (stage === 'intro') {
    return (
      <div className="gx-play">
        {top}
        <div className="gx-card gx-intro">
          <p className="gx-eyebrow">{eyebrow}</p>
          <h2>{title}</h2>
          {scenario.lesson ? <p>{scenario.lesson.tip}</p> : (
            <>
              <p>Plan the day: give every job a truck, in the order the truck should drive it. Fewer minutes is better: driving, dump trips to West Valley City and waiting all count (time spent at the job does not). At {timeLabel(scenario.curveball?.at ?? 690)} a new job comes in, and the miles already driven stay locked.</p>
              <p>{mode === 'practice' || run > 0 ? 'This run is practice and isn\'t scored. Play as many as you like.' : 'This is your scored run for today. Once you lock in, it counts, even if you leave.'}</p>
            </>
          )}
          {scenario.condition && <p className="gx-note gx-note--tip"><b>{scenario.condition.label}: </b>{scenario.condition.note}</p>}
          <div className="gx-facts">
            <span>{scenario.teams.length} truck{scenario.teams.length > 1 ? 's' : ''}</span><span>{jobsN} jobs</span>
            <span>Start {timeLabel(scenario.startMin)}</span><span>Done by {timeLabel(scenario.shiftEnd)}</span>
          </div>
          <div className="gx-actions"><button type="button" className="gx-btn gx-btn--primary gx-btn--big" onClick={() => setStage('plan')}>{scenario.lesson ? 'Start lesson' : 'Start planning'}</button></div>
        </div>
      </div>
    )
  }

  if (stage === 'plan') {
    return (
      <div className="gx-play">
        {top}
        <Board key={`plan${run}`} scenario={scenario} plan={run === 0 && resume?.stage === 'plan' ? resume.plan : emptyPlan(scenario)} onLock={lockPlan}
          tips={tips && run === 0} onPlanChange={track ? p => track({ stage: 'plan', plan: p }) : null} />
      </div>
    )
  }

  if (stage === 'planRes') {
    const { score, result, coach: co } = round
    const good = score.over <= 0 || score.stars >= 2
    return (
      <div className="gx-play">
        {top}
        <div className="gx-card gx-res">
          <div className="gx-hero">
            <Stars n={score.stars} />
            <p className={'gx-headline' + (good ? ' gx-headline--good' : '')}>{score.headline}</p>
            <div className="gx-compare">
              <span>You <b>{result.cost} min</b></span><span>{score.referenceLabel} <b>{best.cost} min</b></span><span>Efficiency <b>{score.efficiency}%</b></span>
            </div>
            {!isDay && !hasCurve && <p className="gx-empty">Pass this lesson twice, on two different days, to unlock the next.</p>}
          </div>
          <Coach lines={co.lines} />
          <ReplayBox scenario={scenario} result={result} bestResult={best.result} bestLabel={score.referenceLabel} />
          <MapPair scenario={scenario} left={result} right={best.result} leftLabel="Your plan" rightLabel={score.referenceLabel} />
          <div className="gx-actions">
            {hasCurve
              ? <button type="button" className="gx-btn gx-btn--primary gx-btn--big" onClick={startCurve}>Next: the curveball</button>
              : <>
                <button type="button" className="gx-btn gx-btn--primary gx-btn--big" onClick={restart}>Play again</button>
                <button type="button" className="gx-btn gx-btn--big" onClick={() => onExit?.()}>Back</button>
              </>}
          </div>
        </div>
      </div>
    )
  }

  if (stage === 'curve') {
    const j = cb.job
    return (
      <div className="gx-play">
        {top}
        <div className="gx-banner" role="status">
          <span className="gx-banner-ico" aria-hidden="true">⚡</span>
          <div>
            <b>Curveball at {timeLabel(cb.at)}: new job in {j.city}, {j.sizeLabel}{j.window ? `, ${jobWindowLabel(j)}` : ''}</b>
            <span>Stops your trucks have already driven are locked. Place the new job, and you may reorder stops that are still ahead.</span>
          </div>
        </div>
        <Board key={`curve${run}`} scenario={cb.scenario} plan={run === 0 && resume?.curvePlan ? resume.curvePlan : cb.plan} frozen={cb.frozen} pinJobId={j.id} lockLabel="Lock in" onLock={lockCurve}
          onPlanChange={track ? p => track({ stage: 'curve', plan: round.plan, lockedPlan: round.plan, curvePlan: p }) : null} />
      </div>
    )
  }

  // final (days)
  const { c, daily } = curve
  const good = daily.totalOver <= 0 || daily.stars >= 2
  return (
    <div className="gx-play">
      {top}
      <div className="gx-card gx-res">
        <div className="gx-hero">
          <Stars n={daily.stars} />
          <p className={'gx-headline' + (good ? ' gx-headline--good' : '')}>{daily.headline}</p>
          <div className="gx-compare">
            <span>Planning <b>{signed(daily.planOver)} min</b></span><span>Curveball <b>{signed(daily.curveOver)} min</b></span><span>Total <b>{signed(daily.totalOver)} min</b></span>
          </div>
        </div>
        <p className="gx-note"><b>Curveball: </b>{c.line}</p>
        {c.bonusLine && <p className="gx-note gx-note--tip"><b>Tip: </b>{c.bonusLine}</p>}
        <Coach lines={round.coach.lines} />
        <ReplayBox label="Replay your planned day" scenario={scenario} result={round.result} bestResult={best.result} bestLabel={round.score.referenceLabel} />
        <h3>Your plan vs the best plan</h3>
        <MapPair scenario={scenario} left={round.result} right={best.result} leftLabel="Your plan" rightLabel={round.score.referenceLabel} />
        <ReplayBox label="Replay the day after the curveball" scenario={cb.scenario} result={c.playerResult} bestResult={c.bestResult} bestLabel="Best move" frozen={cb.frozen} pinJobId={cb.job.id} />
        <h3>After the curveball</h3>
        <MapPair scenario={cb.scenario} left={c.playerResult} right={c.bestResult} leftLabel="Your day" rightLabel="Best move" frozen={cb.frozen} pinJobId={cb.job.id} />
        <div className="gx-actions">
          <button type="button" className="gx-btn gx-btn--primary gx-btn--big" onClick={restart}>Play again</button>
          <CopyResult text={`Gauntlet ${scenario.kind === 'daily' ? String(scenario.seed).replace(/^daily-/, '') : 'practice'}: ${signed(daily.totalOver)} min vs the best plan, ${daily.stars} of 3 stars`} />
          <button type="button" className="gx-btn gx-btn--big" onClick={() => onExit?.()}>Back</button>
        </div>
      </div>
    </div>
  )
}
