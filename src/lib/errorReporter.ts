// /home/claude/merge/src/lib/errorReporter.ts
// Sends problems to the error_logs table (Activity Log → Errors): page crashes, uncaught errors,
// failed API calls (server errors, network failures) and logged errors. Never throws; never blocks the app.
type Source = 'app' | 'api'
type Level = 'error' | 'warning'

let rpc: ((p: Record<string, unknown>) => Promise<unknown>) | null = null
const recent = new Map<string, number>() // key → time sent (skip repeats for a minute)
let sent = 0
const MAX_PER_PAGE_LOAD = 30

/** Called once from lib/supabase.ts with a function that calls the report_error RPC. */
export function setReporter(fn: (p: Record<string, unknown>) => Promise<unknown>) { rpc = fn }

export function reportError(source: Source, level: Level, message: string, detail?: string | null, context?: Record<string, unknown>) {
  try {
    if (!rpc || !message) return
    const key = `${source}|${level}|${message.replace(/\d+/g, '#').slice(0, 200)}`
    const now = Date.now()
    if ((recent.get(key) ?? 0) > now - 60_000 || sent >= MAX_PER_PAGE_LOAD) return
    recent.set(key, now); sent++
    void rpc({
      p_source: source, p_level: level, p_message: message.slice(0, 500), p_detail: detail ? String(detail).slice(0, 8000) : null,
      p_context: {
        path: location.pathname + location.search, browser: navigator.userAgent.slice(0, 200),
        screen: `${innerWidth}×${innerHeight}`, online: navigator.onLine, ...context,
      },
    }).catch(() => undefined)
  } catch { /* the reporter must never break the app */ }
}

const describe = (e: unknown): { message: string; detail?: string } => {
  if (e instanceof Error) return { message: `${e.name}: ${e.message}`, detail: e.stack }
  if (e && typeof e === 'object') {
    const o = e as { message?: string; code?: string; details?: string; hint?: string }
    if (o.message) return { message: o.code ? `[${o.code}] ${o.message}` : o.message, detail: [o.details, o.hint].filter(Boolean).join('\n') || JSON.stringify(e).slice(0, 2000) }
  }
  return { message: String(e) }
}

/** Global listeners: uncaught errors, rejected promises, and console.error calls that carry an error. */
export function installErrorReporting() {
  addEventListener('error', (ev) => {
    if (!ev.error && !ev.message) return
    const { message, detail } = describe(ev.error ?? ev.message)
    // a new version was deployed while the page was open: an old chunk can no longer load
    const level: Level = /Loading chunk|dynamically imported module|Importing a module script failed/i.test(message) ? 'warning' : 'error'
    reportError('app', level, message, detail, { kind: 'uncaught', file: ev.filename ? `${ev.filename}:${ev.lineno}:${ev.colno}` : undefined })
  })
  addEventListener('unhandledrejection', (ev) => {
    const { message, detail } = describe(ev.reason)
    reportError('app', 'error', message, detail, { kind: 'unhandled promise' })
  })
  const orig = console.error.bind(console)
  console.error = (...args: unknown[]) => {
    orig(...args)
    const e = args.find((a) => a instanceof Error || (a && typeof a === 'object' && 'message' in (a as object)))
    if (!e) return // plain text logs (e.g. React development warnings) are not reported
    const { message, detail } = describe(e)
    reportError('app', 'warning', message, detail, { kind: 'logged' })
  }
}

/** fetch wrapper for the Supabase client: reports server errors (5xx) and network failures. */
export function reportingFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const isReport = url.includes('/rpc/report_error')
  const where = (() => { try { const u = new URL(url); return u.pathname.replace(/^\/(rest|functions|auth|storage)\/v1/, '$1') } catch { return url.slice(0, 120) } })()
  return fetch(input, init).then(async (res) => {
    if (!isReport && res.status >= 500) {
      let body = ''
      try { body = (await res.clone().text()).slice(0, 2000) } catch { /* ignore */ }
      let msg = `Server error ${res.status} on ${init?.method ?? 'GET'} ${where}`
      try { const j = JSON.parse(body); if (j?.message || j?.error) msg += `: ${j.message ?? j.error}` } catch { /* not json */ }
      reportError('api', 'error', msg, body, { kind: 'server', status: res.status, method: init?.method ?? 'GET', endpoint: where })
    }
    return res
  }, (err: unknown) => {
    if (!isReport && navigator.onLine && !(err instanceof DOMException && err.name === 'AbortError')) {
      reportError('api', 'warning', `Network request failed: ${init?.method ?? 'GET'} ${where}`, describe(err).message, { kind: 'network', endpoint: where })
    }
    throw err
  })
}