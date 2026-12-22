import React, { useEffect, useState } from 'react'
import { TIP_STEPS, TIPS_KEY, nextTip } from '../../gauntlet/tips.js'
import './gxv2.css'
/** Three one-time tips on the first Lesson 1 / Practice run. A bubble pinned above the bottom edge, with the target outlined. */
export default function CoachMarks({ onDone }) {
  const [i, setI] = useState(0)
  const step = TIP_STEPS[i]
  useEffect(() => {
    const el = document.querySelector(step.target)
    el?.classList.add('gx-tip-target')
    return () => el?.classList.remove('gx-tip-target')
  }, [i, step])
  const finish = () => { try { localStorage.setItem(TIPS_KEY, '1') } catch { /* ignore */ } onDone?.() }
  const next = () => { const n = nextTip(i); if (n < 0) finish(); else setI(n) }
  return (
    <div className="gx-tip" role="dialog" aria-label={`Tip ${i + 1} of ${TIP_STEPS.length}`}>
      <p><b>{i + 1}/{TIP_STEPS.length}</b> {step.text}</p>
      <div className="gx-tip-acts">
        <button type="button" className="gx-link" onClick={finish}>Skip tips</button>
        <button type="button" className="gx-btn gx-btn--primary" onClick={next}>{nextTip(i) < 0 ? 'Got it' : 'Next'}</button>
      </div>
    </div>
  )
}
