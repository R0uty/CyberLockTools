import React from 'react'

// Keeps a tab that throws while rendering (or a lazy chunk that fails to load) from taking down the shell.
// The error resets when `tabKey` changes. A React `key` is not used, so that switching notes
// does not remount NotePane and lose its on-switch save error reporting.
export default class TabErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null, tabKey: props.tabKey }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  static getDerivedStateFromProps(props, state) {
    if (props.tabKey !== state.tabKey) return { error: null, tabKey: props.tabKey }
    return null
  }

  componentDidCatch(error, info) {
    console.error('Rootbook: a tab failed to render', error, info?.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="rb-tab-error" role="alert">
        <p className="rb-tab-error__title">This tab could not be displayed.</p>
        <p className="rb-tab-error__message">{error?.message || String(error)}</p>
        <button type="button" className="rb-button" onClick={this.props.onClose}>
          Close tab
        </button>
      </div>
    )
  }
}
