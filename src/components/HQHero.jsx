import React, { useEffect, useState } from 'react'
import { headlineText } from '../hqBrief'

// Animate a number from 0 to `value` once, ~600ms. Respects reduced motion.
export function useCountUp(value, ms = 650) {
  const [n, setN] = useState(0)
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce || value === 0) { setN(value); return }
    let raf
    const start = performance.now()
    const tick = now => {
      const t = Math.min(1, (now - start) / ms)
      const eased = 1 - Math.pow(1 - t, 3)
      setN(Math.round(value * eased))
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, ms])
  return n
}

export function CountUp({ value }) {
  return <>{useCountUp(value)}</>
}

import { denverWall } from '../dates'
function greeting() {
  const h = denverWall().getHours()
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  return 'Good evening'
}

// Compact hero: greeting + date, then the headline. The headline count is the number of rows in
// the "Needs you today" list, and tapping it scrolls there.
export default function HQHero({ needCount, onJump, onFind }) {
  const date = denverWall().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
  const done = needCount === 0
  return (
    <section className="hero" aria-label="Today at a glance">
      <div className="hero-glow" aria-hidden="true" />
      <span className="hero-eyebrow">{greeting()} · {date}</span>
      {done ? (
        <h2 className="hero-title">{headlineText(0)}</h2>
      ) : (
        <h2 className="hero-title">
          <button type="button" className="hero-link" onClick={onJump} aria-label={`${headlineText(needCount)}. Jump to the list.`}>
            <span>{headlineText(needCount)}</span>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9" /></svg>
          </button>
        </h2>
      )}
      {onFind && (
        <button type="button" className="hero-find" onClick={onFind}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.5" y2="16.5" /></svg>
          Find someone
        </button>
      )}
    </section>
  )
}
