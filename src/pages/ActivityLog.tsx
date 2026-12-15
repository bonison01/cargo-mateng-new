// /home/claude/merge/src/pages/ActivityLog.tsx
// Activity log, rebuilt: a day-by-day timeline of who did what (with field changes), quick counts, and an
// "Errors" tab listing crashes and failures reported by the app, failed API calls and the Edge Functions.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Activity as ActivityIcon, AlertTriangle, Boxes, Bug, Building2, Check, CheckCircle2, ChevronDown, ChevronRight, Clock, Copy, Download,
  FileText, IndianRupee, LogIn, LogOut, MapPin, Package, Pencil, Plus, Printer, RefreshCw, RotateCcw, Search, Server, Settings, Tag, Trash2,
  Truck, UserCog, Users, Zap,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDateTime } from '../lib/charges'
import type { Activity } from '../lib/types'
import { Spinner } from '../components/ui'
import { reportError } from '../lib/errorReporter'

// ───────── shared bits ─────────
const ENTITY: Record<string, { label: string; icon: typeof Package }> = {
  shipment: { label: 'Shipment', icon: Package }, shipment_event: { label: 'Status update', icon: Truck }, payment: { label: 'Payment', icon: IndianRupee },
  bag: { label: 'Bag', icon: Boxes }, customer: { label: 'Customer', icon: Building2 }, user: { label: 'User', icon: UserCog },
  attendance: { label: 'Attendance', icon: Clock }, location: { label: 'Location', icon: MapPin }, settings: { label: 'Settings', icon: Settings },
  zone: { label: 'Zone', icon: Tag }, rate_card: { label: 'Rate card', icon: Tag }, charge_rule: { label: 'Charge rule', icon: Tag },
  docket: { label: 'Docket', icon: FileText }, expense: { label: 'Expense', icon: FileText }, cash_entry: { label: 'Cash entry', icon: IndianRupee },
}
const ACTION: Record<string, { label: string; verb: string; tone: string; icon: typeof Plus }> = {
  created: { label: 'Created', verb: 'created', tone: 'bg-emerald-100 text-emerald-700', icon: Plus },
  updated: { label: 'Updated', verb: 'updated', tone: 'bg-sky-100 text-sky-700', icon: Pencil },
  deleted: { label: 'Deleted', verb: 'deleted', tone: 'bg-red-100 text-red-700', icon: Trash2 },
  printed: { label: 'Printed', verb: 'printed', tone: 'bg-violet-100 text-violet-700', icon: Printer },
  login: { label: 'Signed in', verb: 'signed in', tone: 'bg-slate-100 text-slate-600', icon: LogIn },
  logout: { label: 'Signed out', verb: 'signed out', tone: 'bg-slate-100 text-slate-600', icon: LogOut },
}
const actionOf = (a: string) => ACTION[a] ?? { label: a, verb: a, tone: 'bg-slate-100 text-slate-600', icon: ActivityIcon }
const entityOf = (e: string) => ENTITY[e] ?? { label: e.replace(/_/g, ' '), icon: ActivityIcon }
const HIDE_FIELDS = new Set(['updated_at', 'created_at', 'finalized_by'])

export function entityLink(a: Pick<Activity, 'entity' | 'entity_id'>) {
  if (!a.entity_id) return null
  if (['shipment', 'shipment_event'].includes(a.entity) || (a.entity === 'payment' && (a as Activity).entity_label)) return `/shipments/${a.entity_id}`
  if (a.entity === 'bag') return `/bags/${a.entity_id}`
  if (a.entity === 'customer') return `/customers/${a.entity_id}`
  return null
}
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v))
const nice = (k: string) => k.replace(/_/g, ' ')

export function Changes({ a }: { a: Activity }) {
  if (!a.changes) return <p className="text-xs text-slate-400">No field details.</p>
  const entries = Object.entries(a.changes).filter(([k]) => !HIDE_FIELDS.has(k))
  if (!entries.length) return <p className="text-xs text-slate-400">No field details.</p>
  const isDiff = a.action === 'updated'
  return (
    <div className="overflow-hidden rounded-lg ring-1 ring-slate-200">
      <table className="w-full text-xs">
        {isDiff && <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-400"><tr><th className="px-3 py-1.5 font-medium">Field</th><th className="px-3 py-1.5 font-medium">Before</th><th className="px-3 py-1.5 font-medium">After</th></tr></thead>}
        <tbody className="divide-y divide-slate-100 bg-white">
          {entries.map(([k, v]) => (
            <tr key={k} className="align-top">
              <td className="w-44 px-3 py-1.5 font-medium capitalize text-slate-600">{nice(k)}</td>
              {isDiff ? <>
                <td className="px-3 py-1.5 text-red-600"><span className="break-all line-through decoration-red-300">{show((v as { from: unknown }).from)}</span></td>
                <td className="px-3 py-1.5 text-emerald-700"><span className="break-all">{show((v as { to: unknown }).to)}</span></td>
              </> : <td className="break-all px-3 py-1.5 text-slate-700" colSpan={2}>{show(v)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const ist = (d: Date) => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10)
const todayIST = () => ist(new Date())
const dayLabel = (day: string) => {
  const t = todayIST(), y = ist(new Date(Date.now() - 864e5))
  const nice = new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  return day === t ? `Today · ${nice}` : day === y ? `Yesterday · ${nice}` : nice
}
const timeOf = (at: string) => new Date(at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })
export function ago(at: string) {
  const s = Math.max(0, (Date.now() - new Date(at).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 30 * 86400) return `${Math.floor(s / 86400)} d ago`
  return fmtDateTime(at)
}
const initials = (n: string | null) => (n ?? 'S').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join('') || 'S'

function Stat({ label, value, tone = 'text-ink', hint }: { label: string; value: ReactNode; tone?: string; hint?: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${tone}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-400">{hint}</div>}
    </div>
  )
}

// ───────── page ─────────
export default function ActivityLog() {
  const { hasJob } = useAuth()
  const all = hasJob('admin', 'audit')
  const [params, setParams] = useSearchParams()
  const tab = all && params.get('tab') === 'errors' ? 'errors' : 'activity'
  const setTab = (t: string) => { const p = new URLSearchParams(params); if (t === 'activity') p.delete('tab'); else p.set('tab', t); setParams(p, { replace: true }) }
  const [openErrors, setOpenErrors] = useState<number | null>(null)

  const loadOpen = useCallback(() => {
    if (!all) return
    supabase.from('error_logs').select('id', { count: 'exact', head: true }).eq('resolved', false).then(({ count }) => setOpenErrors(count ?? 0))
  }, [all])
  useEffect(() => { loadOpen() }, [loadOpen])

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{all ? 'Activity log' : 'My activity'}</h1>
          <p className="text-sm text-slate-500">{all ? 'Everything that happens in the app: who did what and when, plus errors and crashes.' : 'Your own actions. Ask an admin for the Activity Log permission to see everyone.'}</p>
        </div>
        {all && (
          <div className="inline-flex rounded-xl bg-white p-1 shadow-sm ring-1 ring-slate-200">
            {[['activity', 'Activity', ActivityIcon], ['errors', 'Errors & crashes', Bug]].map(([k, l, I]) => {
              const Icon = I as typeof Bug
              return (
                <button key={k as string} onClick={() => setTab(k as string)}
                  className={`flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${tab === k ? 'bg-ink text-white' : 'text-slate-600 hover:bg-slate-50'}`}>
                  <Icon size={15} /> {l as string}
                  {k === 'errors' && !!openErrors && <span className={`rounded-full px-1.5 text-xs tabular-nums ${tab === k ? 'bg-white/20' : 'bg-red-100 text-red-700'}`}>{openErrors}</span>}
                </button>
              )
            })}
          </div>
        )}
      </div>
      {tab === 'activity' ? <ActivityTab all={all} /> : <ErrorsTab onChanged={loadOpen} />}
    </div>
  )
}

// ───────── activity timeline ─────────
type Range = 'today' | '7d' | '30d' | 'custom'
const PAGE = 60

function ActivityTab({ all }: { all: boolean }) {
  const [range, setRange] = useState<Range>('7d')
  const [from, setFrom] = useState(ist(new Date(Date.now() - 6 * 864e5)))
  const [to, setTo] = useState(todayIST())
  const [q, setQ] = useState('')
  const [who, setWho] = useState('')
  const [entity, setEntity] = useState('')
  const [action, setAction] = useState('')
  const [rows, setRows] = useState<Activity[] | null>(null)
  const [more, setMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [open, setOpen] = useState<Set<number>>(new Set())
  const [sum, setSum] = useState<{ total: number; by_action: Record<string, number>; by_entity: Record<string, number>; people: number } | null>(null)

  const pick = (r: Range) => {
    setRange(r)
    if (r === 'today') { setFrom(todayIST()); setTo(todayIST()) }
    if (r === '7d') { setFrom(ist(new Date(Date.now() - 6 * 864e5))); setTo(todayIST()) }
    if (r === '30d') { setFrom(ist(new Date(Date.now() - 29 * 864e5))); setTo(todayIST()) }
  }
  const span = useMemo(() => ({
    from: new Date(`${from}T00:00:00+05:30`).toISOString(),
    to: new Date(new Date(`${to}T00:00:00+05:30`).getTime() + 864e5).toISOString(),
  }), [from, to])

  const build = useCallback(() => {
    let qb = supabase.from('activity_log').select('*').gte('at', span.from).lt('at', span.to)
    if (entity) qb = qb.eq('entity', entity)
    if (action) qb = qb.eq('action', action)
    const w = who.trim().replace(/[%,()]/g, '')
    if (w) qb = qb.ilike('user_name', `%${w}%`)
    const t = q.trim().replace(/[%,()]/g, '')
    if (t) qb = qb.or(`entity_label.ilike.%${t}%,summary.ilike.%${t}%,user_name.ilike.%${t}%`)
    return qb.order('at', { ascending: false }).order('id', { ascending: false })
  }, [span, entity, action, who, q])

  const load = useCallback(async () => {
    setRows(null)
    const [{ data }, s] = await Promise.all([
      build().range(0, PAGE),
      supabase.rpc('activity_summary', { p_from: span.from, p_to: span.to }),
    ])
    const list = (data as Activity[]) ?? []
    setRows(list.slice(0, PAGE)); setMore(list.length > PAGE)
    if (!s.error) setSum(s.data as typeof sum)
  }, [build, span])
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t) }, [load])

  async function loadMore() {
    if (!rows) return
    setLoadingMore(true)
    const { data } = await build().range(rows.length, rows.length + PAGE)
    const list = (data as Activity[]) ?? []
    setRows([...rows, ...list.slice(0, PAGE)]); setMore(list.length > PAGE); setLoadingMore(false)
  }

  async function exportCsv() {
    const { data } = await build().limit(10000)
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const lines = ['Time,User,Action,Type,Reference,Summary', ...((data as Activity[]) ?? []).map((a) =>
      [fmtDateTime(a.at), a.user_name, a.action, a.entity, a.entity_label, a.summary].map(esc).join(','))]
    const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }))
    el.download = `activity-${from}-to-${to}.csv`; el.click()
  }

  const days = useMemo(() => {
    const m = new Map<string, Activity[]>()
    for (const a of rows ?? []) { const d = ist(new Date(a.at)); m.set(d, [...(m.get(d) ?? []), a]) }
    return [...m.entries()]
  }, [rows])
  const toggle = (id: number) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const filtersOn = !!(q || who || entity || action)
  const ba = sum?.by_action ?? {}
  const entityOpts = Object.entries(sum?.by_entity ?? {}).sort((a, b) => b[1] - a[1])

  return (
    <div className="space-y-4">
      {/* numbers */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Actions" value={sum ? sum.total.toLocaleString('en-IN') : '·'} hint={range === 'today' ? 'today' : `${from} → ${to}`} />
        <Stat label={all ? 'People active' : 'Days'} value={sum ? (all ? sum.people : days.length) : '·'} />
        <Stat label="Created" value={sum ? (ba.created ?? 0).toLocaleString('en-IN') : '·'} tone="text-emerald-700" />
        <Stat label="Updated · deleted" value={sum ? <>{(ba.updated ?? 0).toLocaleString('en-IN')} <span className="text-base text-red-600">· {(ba.deleted ?? 0).toLocaleString('en-IN')}</span></> : '·'} tone="text-sky-700" />
      </div>

      {/* filters */}
      <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[14rem] flex-1">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="Search AWB, bag code, customer, person, summary…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {all && <input className="input w-40" placeholder="Person" value={who} onChange={(e) => setWho(e.target.value)} />}
          <select className="input w-auto" value={entity} onChange={(e) => setEntity(e.target.value)}>
            <option value="">Everything</option>
            {entityOpts.map(([k, n]) => <option key={k} value={k}>{entityOf(k).label} ({n})</option>)}
            {entity && !entityOpts.some(([k]) => k === entity) && <option value={entity}>{entityOf(entity).label}</option>}
          </select>
          <div className="inline-flex rounded-xl bg-slate-100 p-1 text-sm">
            {([['today', 'Today'], ['7d', '7 days'], ['30d', '30 days'], ['custom', 'Custom']] as const).map(([k, l]) => (
              <button key={k} onClick={() => pick(k)} className={`rounded-lg px-3 py-1 font-medium ${range === k ? 'bg-white shadow-sm' : 'text-slate-600'}`}>{l}</button>
            ))}
          </div>
          {range === 'custom' && (
            <div className="flex items-center gap-1">
              <input className="input w-auto px-2" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
              <span className="text-slate-400">→</span>
              <input className="input w-auto px-2" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
            </div>
          )}
          <button className="btn-ghost" onClick={exportCsv} title="Download as CSV"><Download size={16} /> CSV</button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button onClick={() => setAction('')} className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${!action ? 'bg-ink text-white ring-ink' : 'bg-white text-slate-600 ring-slate-200'}`}>All actions</button>
          {Object.entries(ba).sort((a, b) => b[1] - a[1]).map(([k, n]) => {
            const A = actionOf(k)
            return (
              <button key={k} onClick={() => setAction(action === k ? '' : k)}
                className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ring-1 ${action === k ? 'bg-ink text-white ring-ink' : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300'}`}>
                <A.icon size={12} /> {A.label} <span className={action === k ? 'text-white/70' : 'text-slate-400'}>{n}</span>
              </button>
            )
          })}
          {filtersOn && <button className="ml-auto text-xs text-slate-500 underline" onClick={() => { setQ(''); setWho(''); setEntity(''); setAction('') }}>Clear filters</button>}
        </div>
      </div>

      {/* timeline */}
      {!rows ? <div className="rounded-2xl bg-white p-10 shadow-sm ring-1 ring-slate-200"><Spinner /></div>
        : !rows.length ? (
          <div className="rounded-2xl bg-white p-12 text-center shadow-sm ring-1 ring-slate-200">
            <ActivityIcon className="mx-auto text-slate-300" size={32} />
            <div className="mt-2 font-medium">Nothing here</div>
            <div className="text-sm text-slate-500">No activity {filtersOn ? 'matches these filters' : 'in this period'}.</div>
          </div>
        ) : (
          <div className="space-y-5">
            {days.map(([day, list]) => (
              <section key={day}>
                <div className="sticky top-16 z-10 -mx-1 mb-2 flex items-center gap-2 rounded-lg bg-white/80 px-2 py-1 backdrop-blur">
                  <h2 className="text-sm font-semibold text-ink">{dayLabel(day)}</h2>
                  <span className="rounded-full bg-slate-200/70 px-2 text-xs tabular-nums text-slate-600">{list.length}</span>
                </div>
                <ol className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
                  {list.map((a) => {
                    const A = actionOf(a.action), E = entityOf(a.entity)
                    const link = entityLink(a)
                    const hasChanges = !!a.changes && Object.keys(a.changes).some((k) => !HIDE_FIELDS.has(k))
                    const isOpen = open.has(a.id)
                    return (
                      <li key={a.id} className={hasChanges ? 'cursor-pointer hover:bg-slate-50/70' : ''} onClick={() => hasChanges && toggle(a.id)}>
                        <div className="flex items-start gap-3 px-4 py-3">
                          <span className="w-12 shrink-0 pt-1 text-xs tabular-nums text-slate-400">{timeOf(a.at)}</span>
                          <span className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-full ${A.tone}`} title={A.label}>
                            <E.icon size={15} />
                            <span className="absolute -bottom-0.5 -right-0.5 grid h-4 w-4 place-items-center rounded-full bg-white ring-1 ring-slate-200"><A.icon size={9} /></span>
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-sm leading-snug">
                              {all && <><span className="font-semibold">{a.user_name ?? 'System'}</span>{' '}</>}
                              <span className="text-slate-600">{all ? A.verb : A.label}</span>{' '}
                              <span className="text-slate-500">{E.label.toLowerCase()}</span>{' '}
                              {a.entity_label && (link
                                ? <Link to={link} onClick={(e) => e.stopPropagation()} className="font-mono font-semibold text-brand-700 hover:underline">{a.entity_label}</Link>
                                : <span className="font-mono font-semibold">{a.entity_label}</span>)}
                            </div>
                            {a.summary && <div className="mt-0.5 line-clamp-2 text-sm text-slate-500" title={a.summary}>{a.summary}</div>}
                            {isOpen && <div className="mt-2" onClick={(e) => e.stopPropagation()}><Changes a={a} /></div>}
                          </div>
                          {all && <span className="hidden h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-600 sm:grid" title={a.user_name ?? 'System'}>{initials(a.user_name)}</span>}
                          {hasChanges && <span className="shrink-0 pt-1 text-slate-400">{isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>}
                        </div>
                      </li>
                    )
                  })}
                </ol>
              </section>
            ))}
            {more && (
              <div className="text-center">
                <button className="btn-ghost" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading…' : 'Show older activity'}</button>
              </div>
            )}
          </div>
        )}
    </div>
  )
}

// ───────── errors & crashes ─────────
type ErrRow = {
  id: number; source: 'app' | 'api' | 'edge' | 'db'; level: 'error' | 'warning'; message: string; detail: string | null
  context: Record<string, unknown> | null; count: number; first_seen: string; last_seen: string
  last_user_name: string | null; resolved: boolean; resolved_by: string | null; resolved_at: string | null
}
const SOURCE: Record<ErrRow['source'], { label: string; icon: typeof Bug; tone: string; hint: string }> = {
  app: { label: 'App', icon: Bug, tone: 'bg-orange-50 text-orange-700 ring-orange-200', hint: 'Crash or error in the browser' },
  api: { label: 'Server / API', icon: Server, tone: 'bg-purple-50 text-purple-700 ring-purple-200', hint: 'Database or API call failed' },
  edge: { label: 'Edge function', icon: Zap, tone: 'bg-indigo-50 text-indigo-700 ring-indigo-200', hint: 'Razorpay payment functions' },
  db: { label: 'Database', icon: Server, tone: 'bg-slate-100 text-slate-700 ring-slate-200', hint: 'Reported by the database' },
}

function ErrorsTab({ onChanged }: { onChanged: () => void }) {
  const { hasJob, profile } = useAuth()
  const [state, setState] = useState<'open' | 'resolved' | 'all'>('open')
  const [source, setSource] = useState<'' | ErrRow['source']>('')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<ErrRow[] | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const [copied, setCopied] = useState<number | null>(null)
  const [tick, setTick] = useState(0)
  const [stats, setStats] = useState<{ open: number; day: number; occ: number } | null>(null)

  const load = useCallback(async () => {
    let qb = supabase.from('error_logs').select('*').order('last_seen', { ascending: false }).limit(200)
    if (state !== 'all') qb = qb.eq('resolved', state === 'resolved')
    if (source) qb = qb.eq('source', source)
    const t = q.trim().replace(/[%,()]/g, '')
    if (t) qb = qb.or(`message.ilike.%${t}%,detail.ilike.%${t}%,last_user_name.ilike.%${t}%`)
    const [{ data }, o, d] = await Promise.all([
      qb,
      supabase.from('error_logs').select('id, count').eq('resolved', false),
      supabase.from('error_logs').select('id', { count: 'exact', head: true }).gte('last_seen', new Date(Date.now() - 864e5).toISOString()),
    ])
    setRows((data as ErrRow[]) ?? [])
    const openRows = (o.data as { count: number }[]) ?? []
    setStats({ open: openRows.length, occ: openRows.reduce((a, r) => a + r.count, 0), day: d.count ?? 0 })
  }, [state, source, q, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t) }, [load])

  async function resolve(r: ErrRow, yes: boolean) {
    await supabase.from('error_logs').update(yes
      ? { resolved: true, resolved_by: profile?.full_name ?? 'Admin', resolved_at: new Date().toISOString() }
      : { resolved: false, resolved_by: null, resolved_at: null }).eq('id', r.id)
    setTick((x) => x + 1); onChanged()
  }
  async function resolveAll() {
    if (!rows?.length || !confirm(`Mark all ${rows.filter((r) => !r.resolved).length} listed errors as resolved?`)) return
    await supabase.from('error_logs').update({ resolved: true, resolved_by: profile?.full_name ?? 'Admin', resolved_at: new Date().toISOString() })
      .in('id', rows.filter((r) => !r.resolved).map((r) => r.id))
    setTick((x) => x + 1); onChanged()
  }
  async function remove(r: ErrRow) {
    if (!confirm('Delete this error entry? If it happens again it will come back.')) return
    await supabase.from('error_logs').delete().eq('id', r.id)
    setTick((x) => x + 1); onChanged()
  }
  const copy = async (r: ErrRow) => {
    const text = [`[${SOURCE[r.source].label}] ${r.message}`, `Seen ${r.count}× · first ${fmtDateTime(r.first_seen)} · last ${fmtDateTime(r.last_seen)}`,
      r.context ? `Context: ${JSON.stringify(r.context, null, 2)}` : '', r.detail ?? ''].filter(Boolean).join('\n\n')
    await navigator.clipboard?.writeText(text); setCopied(r.id); setTimeout(() => setCopied(null), 1500)
  }
  const test = () => {
    reportError('app', 'warning', `Test error sent from Activity Log by ${profile?.full_name ?? 'admin'}`, new Error('This is only a test').stack, { kind: 'test' })
    setTimeout(() => setTick((x) => x + 1), 1200); setTimeout(onChanged, 1200)
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Open problems" value={stats ? stats.open : '·'} tone={stats?.open ? 'text-red-600' : 'text-emerald-700'} hint={stats?.open ? 'need a look' : 'all clear'} />
        <Stat label="Times they happened" value={stats ? stats.occ.toLocaleString('en-IN') : '·'} hint="open problems, all time" />
        <Stat label="Seen in last 24 h" value={stats ? stats.day : '·'} hint="different problems" />
        <div className="flex flex-col justify-between rounded-2xl bg-white p-4 text-xs text-slate-500 shadow-sm ring-1 ring-slate-200">
          <div>Reported automatically from the app, failed server calls and the payment functions.</div>
          {hasJob('admin') && <button className="mt-2 self-start text-brand-700 underline" onClick={test}>Send a test error</button>}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
        <div className="inline-flex rounded-xl bg-slate-100 p-1 text-sm">
          {([['open', 'Open'], ['resolved', 'Resolved'], ['all', 'All']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setState(k)} className={`rounded-lg px-3 py-1 font-medium ${state === k ? 'bg-white shadow-sm' : 'text-slate-600'}`}>{l}</button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button onClick={() => setSource('')} className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${!source ? 'bg-ink text-white ring-ink' : 'bg-white text-slate-600 ring-slate-200'}`}>All sources</button>
          {(Object.keys(SOURCE) as ErrRow['source'][]).filter((k) => k !== 'db').map((k) => {
            const S = SOURCE[k]
            return <button key={k} title={S.hint} onClick={() => setSource(source === k ? '' : k)} className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ring-1 ${source === k ? 'bg-ink text-white ring-ink' : 'bg-white text-slate-600 ring-slate-200'}`}><S.icon size={12} /> {S.label}</button>
          })}
        </div>
        <div className="relative ml-auto min-w-[12rem] flex-1 sm:max-w-xs">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search message, details, person…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button className="btn-ghost" onClick={() => setTick((x) => x + 1)} title="Refresh"><RefreshCw size={16} /></button>
        {state !== 'resolved' && !!rows?.some((r) => !r.resolved) && <button className="btn-ghost" onClick={resolveAll}><CheckCircle2 size={16} /> Resolve all</button>}
      </div>

      {!rows ? <div className="rounded-2xl bg-white p-10 shadow-sm ring-1 ring-slate-200"><Spinner /></div>
        : !rows.length ? (
          <div className="rounded-2xl bg-white p-12 text-center shadow-sm ring-1 ring-slate-200">
            <CheckCircle2 className="mx-auto text-emerald-500" size={36} />
            <div className="mt-2 font-semibold">{state === 'open' ? 'All clear' : 'Nothing here'}</div>
            <div className="text-sm text-slate-500">{state === 'open' ? 'No open errors or crashes. New ones show up here automatically.' : 'No errors match these filters.'}</div>
          </div>
        ) : (
          <ul className="space-y-2">
            {rows.map((r) => {
              const S = SOURCE[r.source] ?? SOURCE.app
              const isOpen = open === r.id
              const ctx = r.context ?? {}
              const where = (ctx.function ?? ctx.endpoint ?? ctx.path) as string | undefined
              return (
                <li key={r.id} className={`overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ${r.resolved ? 'ring-slate-200 opacity-75' : 'ring-slate-200'}`}>
                  <button className="flex w-full items-start gap-3 p-4 text-left hover:bg-slate-50/60" onClick={() => setOpen(isOpen ? null : r.id)}>
                    <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${r.resolved ? 'bg-emerald-500' : r.level === 'error' ? 'bg-red-500' : 'bg-amber-400'}`} title={r.resolved ? 'Resolved' : r.level} />
                    <div className="min-w-0 flex-1">
                      <div className={`break-words text-sm font-semibold leading-snug ${isOpen ? '' : 'line-clamp-2'}`}>{r.message}</div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ring-1 ${S.tone}`}><S.icon size={11} /> {S.label}</span>
                        {r.level === 'warning' && <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-700 ring-1 ring-amber-200">warning</span>}
                        <span className="font-semibold tabular-nums text-slate-700">{r.count}×</span>
                        <span title={fmtDateTime(r.last_seen)}>last {ago(r.last_seen)}</span>
                        {where && <span className="max-w-[16rem] truncate font-mono" title={where}>{where}</span>}
                        {r.last_user_name && <span className="inline-flex items-center gap-1"><Users size={11} /> {r.last_user_name}</span>}
                        {r.resolved && <span className="text-emerald-700">Resolved{r.resolved_by && ` by ${r.resolved_by}`}</span>}
                      </div>
                    </div>
                    <span className="shrink-0 pt-0.5 text-slate-400">{isOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}</span>
                  </button>
                  {isOpen && (
                    <div className="space-y-3 border-t border-slate-100 bg-slate-50/60 p-4">
                      <div className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
                        <div><span className="text-slate-500">First seen</span> {fmtDateTime(r.first_seen)}</div>
                        <div><span className="text-slate-500">Last seen</span> {fmtDateTime(r.last_seen)}</div>
                        {Object.entries(ctx).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => (
                          <div key={k} className="min-w-0 truncate" title={String(v)}><span className="capitalize text-slate-500">{nice(k)}</span> <span className="font-mono">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span></div>
                        ))}
                      </div>
                      {r.detail && <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-ink p-3 font-mono text-[11px] leading-relaxed text-slate-100">{r.detail}</pre>}
                      <div className="flex flex-wrap gap-2">
                        {r.resolved
                          ? <button className="btn-ghost h-9 text-sm" onClick={() => resolve(r, false)}><RotateCcw size={15} /> Reopen</button>
                          : <button className="btn-primary h-9 text-sm" onClick={() => resolve(r, true)}><Check size={15} /> Mark resolved</button>}
                        <button className="btn-ghost h-9 text-sm" onClick={() => copy(r)}>{copied === r.id ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />} {copied === r.id ? 'Copied' : 'Copy details'}</button>
                        {hasJob('admin') && <button className="btn-ghost h-9 text-sm text-red-600" onClick={() => remove(r)}><Trash2 size={15} /> Delete</button>}
                        {r.source === 'app' && !!ctx.path && <a className="btn-ghost h-9 text-sm" href={String(ctx.path)} target="_blank" rel="noreferrer"><AlertTriangle size={15} /> Open the page</a>}
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
    </div>
  )
}