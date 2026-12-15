// /home/claude/merge/src/components/ErrorBoundary.tsx
// Catches a crash in a page, shows a friendly message instead of a blank screen, and reports it
// (with the component stack) to Activity Log → Errors.
import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { reportError } from '../lib/errorReporter'

export default class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error, info: ErrorInfo) {
    const chunk = /Loading chunk|dynamically imported module|Importing a module script failed/i.test(error.message)
    reportError('app', chunk ? 'warning' : 'error', `Page crashed: ${error.name}: ${error.message}`,
      `${error.stack ?? ''}\n\nComponent stack:${info.componentStack ?? ''}`, { kind: 'crash' })
  }
  componentDidUpdate(prev: { resetKey?: string }) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null }) // navigated away
  }
  render() {
    const e = this.state.error
    if (!e) return this.props.children
    const chunk = /Loading chunk|dynamically imported module|Importing a module script failed/i.test(e.message)
    return (
      <div className="mx-auto my-16 max-w-md rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200">
        <AlertTriangle className="mx-auto text-amber-500" size={36} />
        <h2 className="mt-3 text-lg font-semibold">{chunk ? 'A new version is available' : 'Something went wrong on this page'}</h2>
        <p className="mt-1 text-sm text-slate-500">
          {chunk ? 'The app was updated while this page was open. Reload to get the latest version.' : 'The problem has been reported automatically. Reloading usually fixes it.'}
        </p>
        {!chunk && <p className="mt-3 break-words rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs text-slate-500">{e.message}</p>}
        <div className="mt-5 flex justify-center gap-2">
          <button className="btn-ghost" onClick={() => history.back()}>Go back</button>
          <button className="btn-primary" onClick={() => location.reload()}><RefreshCw size={16} /> Reload</button>
        </div>
      </div>
    )
  }
}