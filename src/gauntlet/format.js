// Small display helpers shared by the UI and the coaching text.

/** 570 -> "9:30 am" */
export function timeLabel(min) {
  const h24 = Math.floor(min / 60) % 24, m = min % 60
  const h = h24 % 12 || 12
  return `${h}${m ? ':' + String(m).padStart(2, '0') : ''} ${h24 < 12 ? 'am' : 'pm'}`
}

/** [480, 600] -> "8–10 am"; [600, 720] -> "10 am–12 pm"; null -> "Anytime". */
export function windowLabel(win) {
  if (!win) return 'Anytime'
  const a = timeLabel(win[0]), b = timeLabel(win[1])
  const [aa, as] = a.split(' '), [bb, bs] = b.split(' ')
  return as === bs ? `${aa}–${bb} ${bs}` : `${a}–${b}`
}
