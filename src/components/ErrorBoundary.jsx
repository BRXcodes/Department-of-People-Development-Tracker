import React from 'react'
// Contains a crash (or a failed lazy chunk after a deploy) to one screen so the menu keeps working.
// `resetKey` changes (for example the route) clear the error so another page can load.
export default class ErrorBoundary extends React.Component {
  state = { err: null, key: this.props.resetKey }
  static getDerivedStateFromError(err) { return { err } }
  static getDerivedStateFromProps(props, state) {
    return props.resetKey !== state.key ? { err: null, key: props.resetKey } : null
  }
  componentDidCatch(err) { console.error('Screen crashed', err); this.props.onError?.(err) }
  render() {
    if (!this.state.err) return this.props.children
    const { title = 'This page hit a problem', message = 'Your saved data is safe. Reload to try again.' } = this.props
    return (
      <div className="err-card" role="alert">
        <h2>{title}</h2>
        <p>{message}</p>
        <div className="err-actions">
          <button type="button" className="btn btn-primary" onClick={() => location.reload()}>Reload</button>
          <button type="button" className="btn btn-ghost" onClick={() => this.setState({ err: null })}>Try again</button>
        </div>
      </div>
    )
  }
}
