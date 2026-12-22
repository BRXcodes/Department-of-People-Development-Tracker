// First-run coach marks (pure). Three short tips shown once, on the first Lesson 1 or Practice run.
export const TIPS_KEY = 'gx_seen_tips'
export const TIP_STEPS = [
  { target: '.gx-tray .gx-job', text: 'Tap a job to pick it up.' },
  { target: '.gx-lane--on', text: 'Then tap a "+ Place here" slot on a truck.' },
  { target: '.gx-total', text: 'Fewer minutes is better. Undo is always one tap away.' },
]
/** Show the tips only on a first Lesson 1 or Practice run, and only when they were not dismissed before. */
export function shouldShowTips(seen, scenario, mode) {
  if (seen) return false
  if (mode === 'practice') return true
  return mode === 'lesson' && scenario?.lesson?.n === 1
}
/** Next step index, or -1 when the last tip was dismissed. */
export const nextTip = i => (i + 1 < TIP_STEPS.length ? i + 1 : -1)
