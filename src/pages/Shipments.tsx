// /home/claude/cargoflow/src/pages/Shipments.tsx
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ChevronDown, ChevronLeft, ChevronRight, Copy, Eye, FileText, Lock, MoreHorizontal, Package, Pencil, Plus,
  Printer, Receipt, Scale, Search, SlidersHorizontal, Tag, X, Zap, Download, ExternalLink, IndianRupee,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate, inr } from '../lib/charges'
import { MODES, PAYMENT_MODES, STATUSES, type Bag, type Shipment } from '../lib/types'
import { Spinner, StatusBadge } from '../components/ui'
import { CLOSED_STATUSES, PAY_LABEL, PAY_STYLE, payInfo, statusGate } from '../lib/shipmentRules'
import StatusModal from '../components/StatusModal'
import WeighModal from '../components/WeighModal'
import EditShipmentModal from '../components/EditShipmentModal'
import QuickView from '../components/QuickView'
import PaymentPanel from '../components/PaymentPanel'

type Row = Shipment & { bags: { bag_code: string; status: string } | null }

/** Only the columns the list shows — much lighter than select('*'). Full rows are fetched when editing. */
const LIST_COLS = [
  'id', 'awb_number', 'booking_date', 'status', 'transport_mode', 'service_type', 'pieces', 'actual_weight', 'chargeable_weight',
  'needs_review', 'pickup_required', 'delivery_required', 'payment_mode', 'cod_amount', 'sender_name', 'sender_phone', 'sender_city',
  'receiver_name', 'receiver_phone', 'receiver_city', 'receiver_pincode', 'total_amount', 'paid_amount', 'invoice_finalized',
  'bag_id', 'location_id', 'created_at',
].join(', ') + ', bags(bag_code, status)'

// ───────── views (the tabs) ─────────
type View = 'all' | 'nobag' | 'transit' | 'ready' | 'review' | 'due' | 'delivered'
const VIEWS: { key: View; label: string; hint: string }[] = [
  { key: 'all', label: 'All', hint: 'Every booking' },
  { key: 'nobag', label: 'To bag', hint: 'Open bookings not in a bag yet' },
  { key: 'transit', label: 'In transit', hint: 'In a bag that has not been received at the destination yet' },
  { key: 'ready', label: 'At destination', hint: 'Bag received; ready for delivery updates' },
  { key: 'review', label: 'Needs details', hint: 'Quick bookings without a final invoice' },
  { key: 'due', label: 'Payment due', hint: 'Money still to be received' },
  { key: 'delivered', label: 'Delivered', hint: 'Delivered bookings' },
]
const OPEN = `(${CLOSED_STATUSES.map((s) => `"${s}"`).join(',')})`
const RELEASED = '("Received","Closed")'

type DatePreset = 'all' | 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'lastmonth' | 'custom'
const DATE_LABEL: Record<DatePreset, string> = {
  all: 'Any date', today: 'Today', yesterday: 'Yesterday', '7d': 'Last 7 days', '30d': 'Last 30 days', month: 'This month', lastmonth: 'Last month', custom: 'Custom…',
}
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
function dateRange(p: DatePreset, from: string, to: string): [string, string] {
  const t = new Date(), day = 864e5
  switch (p) {
    case 'today': return [iso(t), iso(t)]
    case 'yesterday': return [iso(new Date(+t - day)), iso(new Date(+t - day))]
    case '7d': return [iso(new Date(+t - 6 * day)), iso(t)]
    case '30d': return [iso(new Date(+t - 29 * day)), iso(t)]
    case 'month': return [iso(new Date(t.getFullYear(), t.getMonth(), 1)), iso(t)]
    case 'lastmonth': return [iso(new Date(t.getFullYear(), t.getMonth() - 1, 1)), iso(new Date(t.getFullYear(), t.getMonth(), 0))]
    case 'custom': return [from, to]
    default: return ['', '']
  }
}

const SEARCH_COLS = [
  'awb_number', 'invoice_number', 'sender_name', 'sender_company', 'sender_phone', 'sender_city', 'sender_pincode', 'sender_gstin',
  'receiver_name', 'receiver_company', 'receiver_phone', 'receiver_city', 'receiver_pincode', 'receiver_gstin',
  'billing_name', 'billing_company', 'billing_phone', 'product_description', 'customer_invoice_no', 'third_party_awb',
]

/** Small dropdown that closes on outside click. */
function Pop({ button, children, align = 'right', width = 'w-48' }: { button: (open: boolean) => React.ReactNode; children: React.ReactNode; align?: 'left' | 'right'; width?: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  return (
    <div ref={ref} className="relative">
      <div onClick={() => setOpen(!open)}>{button(open)}</div>
      {open && (
        <div className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} z-30 mt-1.5 ${width} max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-xl`}
          onClick={(e) => { if ((e.target as HTMLElement).closest('[data-close]')) setOpen(false) }}>
          {children}
        </div>
      )}
    </div>
  )
}
const mi = 'flex w-full items-center gap-2.5 px-3 py-2 text-left text-slate-700 hover:bg-slate-50'
const iconBtn = 'grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-ink'

export default function Shipments() {
  const { hasJob, myLocations } = useAuth()
  const [params] = useSearchParams()
  const [rows, setRows] = useState<Row[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [counts, setCounts] = useState<Partial<Record<View, number>>>({})
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(25)
  const [sort, setSort] = useState<'new' | 'old' | 'amount'>('new')

  const [view, setView] = useState<View>(params.get('review') === '1' ? 'review' : 'all')
  const [q, setQ] = useState('')
  const [preset, setPreset] = useState<DatePreset>('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [status, setStatus] = useState('')
  const [mode, setMode] = useState('')
  const [pay, setPay] = useState('')
  const [inv, setInv] = useState<'' | 'final' | 'estimate'>('')
  const [loc, setLoc] = useState('')

  const [selected, setSelected] = useState<string[]>([])
  const [bagFor, setBagFor] = useState<string[] | null>(null)
  const [statusFor, setStatusFor] = useState<Row | null>(null)
  const [payFor, setPayFor] = useState<Row | null>(null)
  const [weighing, setWeighing] = useState<Shipment | null>(null)
  const [editing, setEditing] = useState<Shipment | null>(null)
  const [peek, setPeek] = useState<Shipment | null>(null)

  // Typing waits 300 ms; every other filter applies at once.
  const [term, setTerm] = useState('')
  const [bagIds, setBagIds] = useState<string[]>([])
  useEffect(() => {
    const t = setTimeout(async () => {
      const v = q.trim().replace(/[%,()"]/g, '')
      let ids: string[] = []
      if (/^bag/i.test(v) && v.length >= 5) {
        const { data } = await supabase.from('bags').select('id').ilike('bag_code', `%${v}%`).limit(20)
        ids = ((data as { id: string }[]) ?? []).map((b) => b.id)
      }
      setBagIds(ids); setTerm(v)
    }, 300)
    return () => clearTimeout(t)
  }, [q])

  /** Query with every filter applied, for a given tab. */
  const build = useCallback((v: View, cols: string) => {
    const inner = v === 'transit' || v === 'ready'
    let qb = supabase.from('shipments').select(inner ? cols.replace('bags(', 'bags!inner(') : cols)
    if (term) {
      const ors = SEARCH_COLS.map((c) => `${c}.ilike.%${c === 'awb_number' ? term.split('-')[0] : term}%`)
      if (bagIds.length) ors.push(`bag_id.in.(${bagIds.join(',')})`)
      qb = qb.or(ors.join(','))
    }
    const [f, t] = dateRange(preset, from, to)
    if (f) qb = qb.gte('booking_date', f)
    if (t) qb = qb.lte('booking_date', t)
    if (status) qb = qb.eq('status', status)
    if (mode) qb = qb.eq('transport_mode', mode)
    if (pay) qb = qb.eq('payment_mode', pay)
    if (inv) qb = qb.eq('invoice_finalized', inv === 'final')
    if (loc) qb = qb.eq('location_id', loc)
    switch (v) {
      case 'nobag': qb = qb.is('bag_id', null).not('status', 'in', OPEN); break
      case 'transit': qb = qb.not('bags.status', 'in', RELEASED); break
      case 'ready': qb = qb.in('bags.status', ['Received', 'Closed']).not('status', 'in', OPEN); break
      case 'review': qb = qb.eq('needs_review', true); break
      case 'due': qb = qb.gt('balance_due', 0).neq('status', 'Cancelled'); break
      case 'delivered': qb = qb.eq('status', 'Delivered'); break
    }
    return qb
  }, [term, bagIds, preset, from, to, status, mode, pay, inv, loc])

  // Rows: one light request, no exact count (the tab counts below give the total).
  const seq = useRef(0)
  const load = useCallback(async () => {
    const my = ++seq.current
    setLoading(true)
    let qb = build(view, LIST_COLS)
    qb = sort === 'amount' ? qb.order('total_amount', { ascending: false }) : qb.order('created_at', { ascending: sort === 'old' })
    const { data, error } = await qb.range(page * pageSize, page * pageSize + pageSize) // one extra row = "is there a next page?"
    if (my !== seq.current) return // a newer request already finished
    if (error) console.error(error)
    const list = (data as unknown as Row[]) ?? []
    setHasMore(list.length > pageSize)
    setRows(list.slice(0, pageSize)); setLoading(false)
  }, [build, view, page, pageSize, sort])

  // Tab counts: one database call for all tabs; only re-run when the filters change.
  const loadCounts = useCallback(async () => {
    const [f, t] = dateRange(preset, from, to)
    const { data, error } = await supabase.rpc('shipment_tab_counts', {
      p_search: term || null, p_from: f || null, p_to: t || null, p_status: status || null, p_mode: mode || null,
      p_pay: pay || null, p_final: inv ? inv === 'final' : null, p_loc: loc || null,
    })
    if (!error && data) setCounts(data as Record<View, number>)
  }, [term, preset, from, to, status, mode, pay, inv, loc])

  useEffect(() => { load() }, [load])
  useEffect(() => { loadCounts() }, [loadCounts])
  const reload = () => { load(); loadCounts() }
  const count = counts[view] ?? (page * pageSize + rows.length + (hasMore ? 1 : 0))
  useEffect(() => { setPage(0); setSelected([]) }, [view, term, preset, from, to, status, mode, pay, inv, loc, pageSize])

  const filterCount = [status, mode, pay, inv, loc].filter(Boolean).length
  const clearFilters = () => { setStatus(''); setMode(''); setPay(''); setInv(''); setLoc('') }
  const clearAll = () => { clearFilters(); setQ(''); setPreset('all'); setView('all') }

  async function exportCsv() {
    const { data } = await build(view, '*, bags(bag_code, status)').order('created_at', { ascending: false }).limit(5000)
    const list = (data as unknown as Row[]) ?? []
    const cols = ['awb_number', 'invoice_number', 'booking_date', 'status', 'sender_name', 'sender_phone', 'sender_city', 'receiver_name', 'receiver_phone', 'receiver_city',
      'receiver_pincode', 'transport_mode', 'payment_mode', 'pieces', 'actual_weight', 'chargeable_weight', 'total_amount', 'paid_amount', 'balance_due', 'invoice_finalized'] as const
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csv = [[...cols, 'bag_code', 'bag_status'].join(','),
      ...list.map((r) => [...cols.map((c) => esc(r[c])), esc(r.bags?.bag_code), esc(r.bags?.status)].join(','))].join('\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    a.download = `shipments-${view}-${iso(new Date())}.csv`
    a.click()
  }

  const pages = Math.max(page + 1 + (hasMore ? 1 : 0), Math.ceil(count / pageSize))
  const allOnPage = rows.length > 0 && rows.every((r) => selected.includes(r.id))
  const toggle = (id: string) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  const toggleAll = () => setSelected(allOnPage ? selected.filter((id) => !rows.some((r) => r.id === id)) : [...new Set([...selected, ...rows.map((r) => r.id)])])
  const canEdit = hasJob('booking', 'accounts', 'quick_booking')
  const canStatus = hasJob('operations')
  const canBag = hasJob('operations', 'booking')
  const canPay = hasJob('accounts', 'booking', 'operations', 'quick_booking')
  /** Open the quick view when a row is clicked, unless a control inside it was clicked. */
  const rowClick = (e: React.MouseEvent, s: Row) => { if (!(e.target as HTMLElement).closest('button, a, input, select, label')) setPeek(s) }

  /** The list holds only some columns; edit and weigh need the whole booking. */
  const full = async (s: Row, then: (x: Shipment) => void) => {
    const { data } = await supabase.from('shipments').select('*').eq('id', s.id).single()
    if (data) then(data as Shipment)
  }
  const act = {
    status: (s: Row) => setStatusFor(s),
    pay: (s: Row) => setPayFor(s),
    bag: (s: Row) => setBagFor([s.id]),
    weigh: (s: Row) => full(s, setWeighing),
    edit: (s: Row) => full(s, setEditing),
    peek: (s: Row) => setPeek(s),
  }
  const perms = { canEdit, canStatus, canBag, canPay }

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      {/* ── header ── */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">Shipments</h1>
          <p className="truncate text-sm text-slate-500">{VIEWS.find((v) => v.key === view)!.hint} · {count.toLocaleString('en-IN')}</p>
        </div>
        <div className="flex gap-2">
          {hasJob('booking', 'quick_booking') && <Link to="/quick-booking" className="btn-ghost" title="Quick booking"><Zap size={16} /> <span className="hidden sm:inline">Quick booking</span></Link>}
          {hasJob('booking') && <Link to="/shipments/new" className="btn-primary" title="New booking"><Plus size={16} /> <span className="hidden sm:inline">New booking</span><span className="sm:hidden">New</span></Link>}
        </div>
      </div>

      {/* ── tabs ── */}
      <div className="-mx-4 flex gap-1 overflow-x-auto border-b border-slate-200 px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
        {VIEWS.map((v) => (
          <button key={v.key} onClick={() => setView(v.key)} title={v.hint}
            className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition ${view === v.key ? 'border-ink text-ink' : 'border-transparent text-slate-500 hover:text-ink'}`}>
            {v.label}
            <span className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${view === v.key ? 'bg-ink text-white' : v.key === 'due' && counts.due ? 'bg-rose-50 text-rose-600' : v.key === 'review' && counts.review ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-500'}`}>
              {counts[v.key] ?? '·'}
            </span>
          </button>
        ))}
      </div>

      {/* ── toolbar ── */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-auto sm:min-w-[240px] sm:flex-1">
          <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input h-10 pl-10 pr-9" placeholder="Search AWB, name, phone, city, PIN, bag code…" value={q} onChange={(e) => setQ(e.target.value)} />
          {q && <button className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-ink" onClick={() => setQ('')}><X size={16} /></button>}
        </div>
        <select className="input h-10 w-auto min-w-0 flex-1 sm:flex-none" value={preset} onChange={(e) => setPreset(e.target.value as DatePreset)}>
          {(Object.keys(DATE_LABEL) as DatePreset[]).map((p) => <option key={p} value={p}>{DATE_LABEL[p]}</option>)}
        </select>
        {preset === 'custom' && (
          <div className="flex items-center gap-1">
            <input className="input h-10 w-auto" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <span className="text-slate-400">–</span>
            <input className="input h-10 w-auto" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        )}
        <Pop width="w-72" button={(open) => (
          <button className={`btn-ghost h-10 ${filterCount ? 'border-ink text-ink' : ''}`}>
            <SlidersHorizontal size={16} /> <span className="hidden sm:inline">Filters</span>{filterCount ? ` · ${filterCount}` : ''} <ChevronDown size={14} className={open ? 'rotate-180' : ''} />
          </button>
        )}>
          <div className="space-y-2.5 p-3">
            <Sel label="Status" value={status} onChange={setStatus} options={STATUSES} />
            <Sel label="Transport" value={mode} onChange={setMode} options={MODES} />
            <Sel label="Payment mode" value={pay} onChange={setPay} options={PAYMENT_MODES} />
            <Sel label="Invoice" value={inv} onChange={(v) => setInv(v as typeof inv)} options={['final', 'estimate']} names={{ final: 'Finalized', estimate: 'Estimate only' }} />
            {myLocations.length > 1 && <Sel label="Location" value={loc} onChange={setLoc} options={myLocations.map((l) => l.id)} names={Object.fromEntries(myLocations.map((l) => [l.id, l.name]))} />}
            <div className="flex justify-between pt-1">
              <button className="text-xs text-slate-500 hover:text-ink" onClick={clearFilters}>Reset</button>
              <button data-close className="btn-primary btn-sm">Done</button>
            </div>
          </div>
        </Pop>
        <select className="input h-10 w-auto min-w-0 flex-1 sm:flex-none" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="new">Newest</option><option value="old">Oldest</option><option value="amount">Highest amount</option>
        </select>
        {hasJob('reports', 'accounts') && <button className="btn-ghost h-10" onClick={exportCsv} title="Download these results as CSV"><Download size={16} /></button>}
      </div>

      {/* ── selection bar ── */}
      {selected.length > 0 && (
        <div className="sticky top-2 z-20 flex flex-wrap items-center gap-3 rounded-xl bg-ink px-4 py-2.5 text-sm text-white shadow-lg">
          <b>{selected.length} selected</b>
          {canBag && <button className="flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1 hover:bg-white/25" onClick={() => setBagFor(selected)}><Package size={15} /> Add to bag</button>}
          <button className="ml-auto text-slate-300 hover:text-white" onClick={() => setSelected([])}>Clear</button>
        </div>
      )}

      {/* ── list ── */}
      <div className="card overflow-hidden">
        {/* desktop table */}
        <table className="hidden w-full lg:table">
          <thead className="border-b border-slate-200 bg-slate-50/70">
            <tr className="text-left text-xs font-medium text-slate-500">
              <th className="w-10 py-3 pl-4"><input type="checkbox" checked={allOnPage} onChange={toggleAll} /></th>
              <th className="px-3 py-3">Booking</th>
              <th className="px-3 py-3">Route</th>
              <th className="px-3 py-3">Bag</th>
              <th className="px-3 py-3">Status</th>
              <th className="px-3 py-3">Payment</th>
              <th className="w-28 py-3 pr-4" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((s) => (
              <tr key={s.id} onClick={(e) => rowClick(e, s)}
                className={`cursor-pointer transition hover:bg-slate-50 ${selected.includes(s.id) ? 'bg-brand-50/50' : ''} ${loading ? 'opacity-60' : ''}`}>
                <td className="py-3.5 pl-4 align-top"><input type="checkbox" className="mt-1" checked={selected.includes(s.id)} onChange={() => toggle(s.id)} /></td>
                <td className="px-3 py-3.5 align-top"><BookingCell s={s} /></td>
                <td className="px-3 py-3.5 align-top"><RouteCell s={s} /></td>
                <td className="px-3 py-3.5 align-top"><BagCell s={s} canBag={canBag} onBag={() => act.bag(s)} /></td>
                <td className="px-3 py-3.5 align-top"><StatusCell s={s} can={canStatus} onClick={() => act.status(s)} /></td>
                <td className="px-3 py-3.5 align-top"><PayCell s={s} can={canPay} canEdit={canEdit} onPay={() => act.pay(s)} onWeigh={() => act.weigh(s)} /></td>
                <td className="py-3.5 pr-4 align-top"><Actions s={s} act={act} perms={perms} /></td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* phones / tablets: one card per booking */}
        <ul className="divide-y divide-slate-100 lg:hidden">
          {rows.map((s) => <MobileCard key={s.id} s={s} selected={selected.includes(s.id)} onToggle={() => toggle(s.id)}
            onOpen={(e) => rowClick(e, s)} act={act} perms={perms} />)}
        </ul>

        {loading && !rows.length && <div className="p-10"><Spinner /></div>}
        {!loading && !rows.length && (
          <div className="p-14 text-center">
            <Package size={36} className="mx-auto text-slate-300" />
            <div className="mt-3 font-medium">Nothing here</div>
            <div className="text-sm text-slate-500">No bookings match this tab and these filters.</div>
            {(q || filterCount > 0 || preset !== 'all' || view !== 'all') && <button className="mt-3 text-sm text-brand-600 hover:underline" onClick={clearAll}>Show all bookings</button>}
          </div>
        )}

        {/* pagination */}
        {count > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
            <div className="flex items-center gap-2">
              <span>{page * pageSize + 1}–{Math.min(count, (page + 1) * pageSize)} of {count.toLocaleString('en-IN')}</span>
              <select className="input h-8 w-auto py-0" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>{[25, 50, 100].map((n) => <option key={n} value={n}>{n} / page</option>)}</select>
            </div>
            <div className="flex items-center gap-1">
              <button className={iconBtn} disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={18} /></button>
              <span className="px-2 tabular-nums">{page + 1} / {pages}</span>
              <button className={iconBtn} disabled={!hasMore} onClick={() => setPage(page + 1)}><ChevronRight size={18} /></button>
            </div>
          </div>
        )}
      </div>

      {bagFor && <BulkBagModal ids={bagFor} rows={rows} onClose={() => setBagFor(null)} onDone={() => { setBagFor(null); setSelected([]); reload() }} />}
      {peek && <QuickView id={peek.id} awb={peek.awb_number} onClose={() => setPeek(null)} onChanged={reload} />}
      {editing && <EditShipmentModal s={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload() }} />}
      {weighing && <WeighModal s={weighing} onClose={() => setWeighing(null)} onSaved={() => { setWeighing(null); reload() }} />}
      {payFor && <PaymentPanel s={payFor} onClose={() => setPayFor(null)} onSaved={() => { setPayFor(null); reload() }} />}
      {statusFor && (() => {
        const g = statusGate(statusFor)
        return (
          <StatusModal shipmentId={statusFor.id} awb={statusFor.awb_number} current={statusFor.status}
            allowed={g.allowed} note={g.kind === 'prebag' ? g.reason : undefined}
            onClose={() => setStatusFor(null)} onSaved={() => { setStatusFor(null); reload() }} />
        )
      })()}
    </div>
  )
}

// ───────── cells ─────────

function BookingCell({ s }: { s: Row }) {
  return (
    <div>
      <div className="font-mono text-[15px] font-semibold tracking-tight">{s.awb_number}</div>
      <div className="mt-0.5 text-xs text-slate-500">{fmtDate(s.booking_date)} · {s.transport_mode} · {s.pieces} box{s.pieces > 1 ? 'es' : ''} · {s.invoice_finalized ? s.chargeable_weight : s.actual_weight} kg</div>
      {(s.needs_review || s.pickup_required || s.delivery_required || s.payment_mode === 'COD') && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {s.needs_review && <Tagx tone="bg-amber-100 text-amber-800">Needs details</Tagx>}
          {s.pickup_required && <Tagx tone="bg-sky-50 text-sky-700">Pickup</Tagx>}
          {s.delivery_required && <Tagx tone="bg-slate-100 text-slate-600">Door delivery</Tagx>}
          {s.payment_mode === 'COD' && <Tagx tone="bg-violet-50 text-violet-700">COD {inr(s.cod_amount)}</Tagx>}
        </div>
      )}
    </div>
  )
}
const Tagx = ({ tone, children }: { tone: string; children: React.ReactNode }) => <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${tone}`}>{children}</span>

function RouteCell({ s }: { s: Row }) {
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2 text-sm">
      <div className="min-w-0">
        <div className="font-medium leading-snug">{s.sender_city || '—'}</div>
        <div className="truncate text-xs text-slate-500" title={`${s.sender_name} · ${s.sender_phone}`}>{s.sender_name}</div>
      </div>
      <span className="pt-0.5 text-slate-300">→</span>
      <div className="min-w-0">
        <div className="font-medium leading-snug">{s.receiver_city} <span className="font-normal text-slate-400">{s.receiver_pincode}</span></div>
        <div className="truncate text-xs text-slate-500" title={`${s.receiver_name} · ${s.receiver_phone}`}>{s.receiver_name} · {s.receiver_phone}</div>
      </div>
    </div>
  )
}

function BagCell({ s, canBag, onBag }: { s: Row; canBag: boolean; onBag: () => void }) {
  if (s.bags) {
    return (
      <Link to={`/bags/${s.bag_id}`} className="group inline-flex flex-col">
        <span className="font-mono text-xs font-semibold text-violet-700 group-hover:underline">{s.bags.bag_code}</span>
        <span className="text-[11px] text-slate-500">{s.bags.status}</span>
      </Link>
    )
  }
  if (CLOSED_STATUSES.includes(s.status)) return <span className="text-xs text-slate-300">—</span>
  return canBag
    ? <button onClick={onBag} className="inline-flex items-center gap-1 rounded-md border border-dashed border-slate-300 px-2 py-1 text-xs text-slate-500 hover:border-brand-500 hover:text-brand-600"><Plus size={12} /> Bag</button>
    : <span className="text-xs text-slate-400">Not bagged</span>
}

function StatusCell({ s, can, onClick }: { s: Row; can: boolean; onClick: () => void }) {
  const g = statusGate(s)
  if (g.kind === 'bag') {
    return (
      <div title={g.reason} className="inline-flex flex-col items-start gap-1">
        <span className="inline-flex items-center gap-1"><StatusBadge status={s.status} /><Lock size={13} className="text-slate-400" /></span>
        <span className="text-[11px] text-slate-400">moves with bag</span>
      </div>
    )
  }
  const sub = g.kind === 'prebag' && !CLOSED_STATUSES.includes(s.status) ? 'bag it to dispatch' : null
  if (!can) return <div className="inline-flex flex-col items-start gap-1"><StatusBadge status={s.status} />{sub && <span className="text-[11px] text-slate-400">{sub}</span>}</div>
  return (
    <button onClick={onClick} title={g.kind === 'prebag' ? g.reason : 'Change status'} className="group inline-flex flex-col items-start gap-1">
      <span className="inline-flex items-center gap-1"><StatusBadge status={s.status} /><Pencil size={12} className="text-slate-300 group-hover:text-brand-600" /></span>
      {sub && <span className="text-[11px] text-slate-400">{sub}</span>}
    </button>
  )
}

function PayCell({ s, can, canEdit, onPay, onWeigh }: { s: Row; can: boolean; canEdit: boolean; onPay: () => void; onWeigh: () => void }) {
  const p = payInfo(s)
  if (p.state === 'none') return <span className="text-xs text-slate-300">—</span>
  const amount = p.total > 0 ? `${p.estimate ? '~' : ''}${inr(p.total)}` : 'TBC'
  const body = (
    <>
      <div className="flex items-center gap-2">
        <span className={`font-semibold tabular-nums ${p.estimate ? 'text-slate-500' : ''}`}>{amount}</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${PAY_STYLE[p.state]}`}>{PAY_LABEL[p.state]}</span>
      </div>
      <div className="mt-0.5 text-[11px] text-slate-500">
        {s.payment_mode}{p.state === 'partly' && ` · ${inr(p.balance)} left`}
      </div>
    </>
  )
  return (
    <div>
      {can
        ? <button onClick={onPay} className="rounded-lg text-left hover:opacity-80" title="Payment details">{body}</button>
        : <div>{body}</div>}
      {p.estimate && canEdit && s.status !== 'Cancelled' && (
        <button onClick={onWeigh} className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 hover:underline"><Scale size={12} /> Finalize invoice</button>
      )}
    </div>
  )
}

type Act = Record<'status' | 'pay' | 'bag' | 'weigh' | 'edit' | 'peek', (s: Row) => void>
function Actions({ s, act, perms, compact = false }: { s: Row; act: Act; perms: { canEdit: boolean; canStatus: boolean; canBag: boolean; canPay: boolean }; compact?: boolean }) {
  const g = statusGate(s)
  return (
    <div className="flex items-center justify-end gap-0.5">
      {!compact && <button className={iconBtn} title="Quick view" onClick={() => act.peek(s)}><Eye size={18} /></button>}
      <a className={iconBtn} title="Print receipt" href={`/shipments/${s.id}/receipt`} target="_blank" rel="noreferrer"><Receipt size={18} /></a>
      <a className={iconBtn} title={`Print labels (${s.pieces} box${s.pieces > 1 ? 'es' : ''})`} href={`/shipments/${s.id}/label`} target="_blank" rel="noreferrer"><Tag size={18} /></a>
      <Pop width="w-56" button={() => <button className={iconBtn} title="More"><MoreHorizontal size={18} /></button>}>
        {perms.canEdit && <button data-close className={mi} onClick={() => act.edit(s)}><Pencil size={15} /> Edit booking</button>}
        {perms.canEdit && <button data-close className={mi} onClick={() => act.weigh(s)}><Scale size={15} /> {s.invoice_finalized ? 'Final value' : 'Weigh & finalize'}</button>}
        {perms.canPay && <button data-close className={mi} onClick={() => act.pay(s)}><IndianRupee size={15} /> Payment</button>}
        {perms.canStatus && g.kind !== 'bag' && <button data-close className={mi} onClick={() => act.status(s)}><FileText size={15} /> Change status</button>}
        {perms.canBag && !s.bag_id && !CLOSED_STATUSES.includes(s.status) && <button data-close className={mi} onClick={() => act.bag(s)}><Package size={15} /> Add to bag</button>}
        <div className="my-1 border-t border-slate-100" />
        <a data-close className={mi} href={`/shipments/${s.id}/receipt`} target="_blank" rel="noreferrer"><Receipt size={15} /> Receipt</a>
        {s.invoice_finalized
          ? <a data-close className={mi} href={`/shipments/${s.id}/invoice`} target="_blank" rel="noreferrer"><Printer size={15} /> Tax invoice</a>
          : <span className={`${mi} cursor-not-allowed text-slate-300`} title="Finalize the invoice first"><Printer size={15} /> Tax invoice</span>}
        <a data-close className={mi} href={`/shipments/${s.id}/label`} target="_blank" rel="noreferrer"><Tag size={15} /> Labels</a>
        <Link data-close className={mi} to={`/shipments/${s.id}`}><ExternalLink size={15} /> Open full page</Link>
        <button data-close className={mi} onClick={() => navigator.clipboard?.writeText(s.awb_number)}><Copy size={15} /> Copy AWB</button>
      </Pop>
    </div>
  )
}

function MobileCard({ s, selected, onToggle, onOpen, act, perms }: {
  s: Row; selected: boolean; onToggle: () => void; onOpen: (e: React.MouseEvent) => void; act: Act
  perms: { canEdit: boolean; canStatus: boolean; canBag: boolean; canPay: boolean }
}) {
  const g = statusGate(s)
  const p = payInfo(s)
  return (
    <li onClick={onOpen} className={`px-4 py-3.5 active:bg-slate-50 ${selected ? 'bg-brand-50/60' : ''}`}>
      {/* line 1: AWB + status */}
      <div className="flex items-center gap-3">
        <input type="checkbox" checked={selected} onChange={onToggle} className="h-4 w-4 shrink-0" />
        <div className="min-w-0 flex-1 font-mono text-[15px] font-semibold">{s.awb_number}</div>
        {perms.canStatus && g.kind !== 'bag'
          ? <button onClick={() => act.status(s)} className="shrink-0"><StatusBadge status={s.status} /></button>
          : <span className="inline-flex shrink-0 items-center gap-1"><StatusBadge status={s.status} />{g.kind === 'bag' && <Lock size={12} className="text-slate-400" />}</span>}
      </div>
      {/* line 2–3: route + receiver */}
      <div className="mt-2 pl-7">
        <div className="text-[15px] font-medium leading-snug">
          {s.sender_city || '—'} <span className="text-slate-300">→</span> {s.receiver_city} <span className="text-sm font-normal text-slate-400">{s.receiver_pincode}</span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm text-slate-500">
          <span className="truncate">{s.receiver_name}</span>
          <a href={`tel:${s.receiver_phone}`} className="text-brand-600">{s.receiver_phone}</a>
        </div>
        <div className="mt-1 text-xs text-slate-400">{fmtDate(s.booking_date)} · {s.transport_mode} · {s.pieces} box{s.pieces > 1 ? 'es' : ''} · {s.invoice_finalized ? s.chargeable_weight : s.actual_weight} kg</div>
        {(s.needs_review || s.pickup_required || s.payment_mode === 'COD') && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {s.needs_review && <Tagx tone="bg-amber-100 text-amber-800">Needs details</Tagx>}
            {s.pickup_required && <Tagx tone="bg-sky-50 text-sky-700">Pickup</Tagx>}
            {s.payment_mode === 'COD' && <Tagx tone="bg-violet-50 text-violet-700">COD {inr(s.cod_amount)}</Tagx>}
          </div>
        )}
      </div>
      {/* line 4: bag · payment · actions */}
      <div className="mt-3 flex items-center gap-2 pl-7">
        {s.bags
          ? <Link to={`/bags/${s.bag_id}`} className="shrink-0 whitespace-nowrap rounded-md bg-violet-50 px-2 py-1 font-mono text-[11px] font-semibold text-violet-700" title={`${s.bags.bag_code} · ${s.bags.status}`}>…{s.bags.bag_code.slice(-4)}</Link>
          : !CLOSED_STATUSES.includes(s.status) && perms.canBag
            ? <button onClick={() => act.bag(s)} className="inline-flex shrink-0 items-center gap-1 rounded-md border border-dashed border-slate-300 px-2 py-1 text-xs text-slate-500"><Plus size={12} /> Bag</button>
            : null}
        {p.state !== 'none' && (
          <button onClick={() => perms.canPay && act.pay(s)} className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap rounded-md px-1 py-1">
            <span className={`text-sm font-semibold tabular-nums ${p.estimate ? 'text-slate-500' : ''}`}>{p.total > 0 ? `${p.estimate ? '~' : ''}${inr(p.total)}` : 'TBC'}</span>
            <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${PAY_STYLE[p.state]}`}>{PAY_LABEL[p.state]}</span>
          </button>
        )}
        <div className="ml-auto -mr-2 shrink-0"><Actions s={s} act={act} perms={perms} compact /></div>
      </div>
    </li>
  )
}

function Sel({ label, value, onChange, options, names = {} }: {
  label: string; value: string; onChange: (v: string) => void; options: readonly string[]; names?: Record<string, string>
}) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Any</option>
        {options.map((o) => <option key={o} value={o}>{names[o] ?? o}</option>)}
      </select>
    </label>
  )
}

// ───────── add to bag ─────────

function BulkBagModal({ ids, rows, onClose, onDone }: { ids: string[]; rows: Row[]; onClose: () => void; onDone: () => void }) {
  const [bags, setBags] = useState<Bag[]>([])
  const [bag, setBag] = useState('')
  const [newDest, setNewDest] = useState('')
  const [move, setMove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState<string[]>([])
  useEffect(() => { supabase.from('bags').select('*').eq('status', 'Open').order('created_at', { ascending: false }).then(({ data }) => setBags((data as Bag[]) ?? [])) }, [])

  async function run() {
    setBusy(true); setLog([])
    let target = bag
    if (target === 'new') {
      const { data, error } = await supabase.from('bags').insert({ destination: newDest || null }).select('id, bag_code').single()
      if (error) { setLog([error.message]); setBusy(false); return }
      target = data.id as string
    }
    const out: string[] = []
    for (const id of ids) {
      const awb = rows.find((r) => r.id === id)?.awb_number
      if (!awb) continue
      const { error } = await supabase.rpc('add_to_bag', { p_bag: target, p_awb: awb, p_move: move })
      out.push(error ? `${awb}: ${error.message}` : `✓ ${awb}`)
    }
    setLog(out); setBusy(false)
    if (out.every((l) => l.startsWith('✓'))) onDone()
  }

  const one = ids.length === 1 ? rows.find((r) => r.id === ids[0]) : null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
      <div className="card w-full max-w-md space-y-4 p-6" onClick={(e) => e.stopPropagation()}>
        <div>
          <h3 className="text-lg font-semibold">Add to bag</h3>
          <p className="text-sm text-slate-500">{one ? <>AWB <span className="font-mono">{one.awb_number}</span> · {one.receiver_city}</> : `${ids.length} bookings`}</p>
        </div>
        <select className="input" value={bag} onChange={(e) => setBag(e.target.value)}>
          <option value="">Choose an open bag…</option>
          <option value="new">+ New bag</option>
          {bags.map((b) => <option key={b.id} value={b.id}>{b.bag_code}{b.destination ? ` · ${b.destination}` : ''}</option>)}
        </select>
        {bag === 'new' && <input className="input" placeholder="Destination hub / city / PIN" value={newDest} onChange={(e) => setNewDest(e.target.value)} />}
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={move} onChange={(e) => setMove(e.target.checked)} /> Move it if it's already in another open bag</label>
        {log.length > 0 && <div className="max-h-40 overflow-auto rounded-lg bg-slate-50 p-2 font-mono text-xs">{log.map((l, i) => <div key={i} className={l.startsWith('✓') ? 'text-emerald-700' : 'text-red-600'}>{l}</div>)}</div>}
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={log.length ? onDone : onClose}>{log.length ? 'Done' : 'Cancel'}</button>
          <button className="btn-primary" disabled={!bag || busy} onClick={run}>{busy ? 'Adding…' : 'Add to bag'}</button>
        </div>
      </div>
    </div>
  )
}