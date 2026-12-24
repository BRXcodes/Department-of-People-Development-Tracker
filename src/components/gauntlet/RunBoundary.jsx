import React from 'react'
import './RunBoundary.css'
/** Contains a crash inside one Gauntlet run: the hub, the saved scores and the rest of the app keep working. */
export default class RunBoundary extends React.Component {
  state = { err: null }
  static getDerivedStateFromError(err) { return { err } }
  componentDidCatch(err) {
    console.warn('Gauntlet run crashed', err)
    // A crash right after resuming may come from the saved run: drop it so it cannot crash again on the next open.
    if (this.props.resumed) { try { localStorage.removeItem('gx_run') } catch { /* ignore */ } }
  }
  render() {
    if (!this.state.err) return this.props.children
    return (
      <div className="gx-card gx-crash" role="alert">
        <h3>This run hit a problem</h3>
        <p className="gx-sub">Your saved scores are safe. Go back to the hub and start again.</p>
        <button type="button" className="gx-btn gx-btn--primary gx-btn--big" onClick={() => this.props.onExit?.()}>Back to the hub</button>
      </div>
    )
  }
}
