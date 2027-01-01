import React from 'react'
// One-tap switch between End of Day and Start of Day, shown in place of the page title.
// `active` is 'eod' or 'sod'; `onSwitch(view)` changes the page.
export default function DayToggle({ active, onSwitch }) {
  return (
    <div className="day-toggle" role="tablist" aria-label="End of Day / Start of Day">
      <button type="button" role="tab" aria-selected={active === 'eod'} className={'day-toggle-btn' + (active === 'eod' ? ' is-on' : '')} onClick={() => active !== 'eod' && onSwitch('eod')}>End of Day</button>
      <button type="button" role="tab" aria-selected={active === 'sod'} className={'day-toggle-btn' + (active === 'sod' ? ' is-on' : '')} onClick={() => active !== 'sod' && onSwitch('sod')}>Start of Day</button>
    </div>
  )
}
