// /home/claude/cargoflow/src/pages/Shipments.tsx
import { Ic } from '../components/icons'
import { MoreHorizontal } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate, inr } from '../lib/charges'
import { MODES, PAYMENT_MODES, STATUSES, type Bag, type Shipment } from '../lib/types'
import { Spinner, StatusBadge } from '../components/ui'
import StatusModal from '../components/StatusModal'
import WeighModal from '../components/WeighModal'
import EditShipmentModal from '../components/EditShipmentModal'
import QuickView from '../components/QuickView'

type Row = Shipment & { payments: { amount: number }[]; bags: { bag_code: string; status: string } | null }
/** Bag statuses after which each booking's own status can be changed. */
const BAG_RELEASED = ['Received', 'Closed']
type DatePreset = 'all' | 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'lastmonth' | 'custom'

const SEARCH_COLS = [
  'awb_number', 'invoice_number', 'sender_name', 'sender_company', 'sender_phone', 'sender_email', 'sender_city', 'sender_pincode', 'sender_gstin',
  'receiver_name', 'receiver_company', 'receiver_phone', 'receiver_email', 'receiver_city', 'receiver_pincode', 'receiver_gstin',
  'billing_name', 'billing_company', 'billing_phone', 'product_description', 'customer_invoice_no', 'third_party_awb',
]
const DATE_LABEL: Record<DatePreset, string> = {
  all: 'All dates', today: 'Today', yesterday: 'Yesterday', '7d': 'Last 7 days', '30d': 'Last 30 days', month: 'This month', lastmonth: 'Last month', custom: 'Custom range',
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

function PayStatus({ s }: { s: Row }) {
  if (s.status === 'Cancelled') return null
  if (!s.invoice_finalized) return <span className="text-[11px] font-medium text-amber-700">estimate</span>
  const paid = (s.payments ?? []).reduce((a, p) => a + Number(p.amount), 0)
  const bal = Number(s.total_amount) - paid
  return bal <= 0
    ? <span className="text-[11px] font-medium text-emerald-700">● Paid</span>
    : <span className="text-[11px] font-medium text-rose-600">● Due {inr(bal)}</span>
}

function Menu({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  return (
    <div ref={ref} className="relative">
      <button className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" onClick={() => setOpen(!open)} title="More actions"><MoreHorizontal size={19} /></button>
      {open && <div className="absolute right-0 z-30 mt-1 w-44 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg" onClick={() => setOpen(false)}>{children}</div>}
    </div>
  )
}
const mi = 'block w-full px-3 py-1.5 text-left hover:bg-slate-50'

function Chip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700">
      {label}<button className="text-brand-500 hover:text-brand-700" onClick={onClear}>✕</button>
    </span>
  )
}

export default function Shipments() {
  const { hasJob, myLocations } = useAuth()
  const [params] = useSearchParams()
  const [rows, setRows] = useState<Row[]>([])
  const [count, setCount] = useState(0)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(25)
  const [sort, setSort] = useState<'new' | 'old' | 'amount'>('new')

  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [preset, setPreset] = useState<DatePreset>('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [bagF, setBagF] = useState<'' | 'yes' | 'no'>('')
  const [mode, setMode] = useState('')
  const [pay, setPay] = useState('')
  const [inv, setInv] = useState<'' | 'final' | 'estimate'>('')
  const [review, setReview] = useState(params.get('review') === '1')
  const [loc, setLoc] = useState('')
  const [showMore, setShowMore] = useState(false)

  const [selected, setSelected] = useState<string[]>([])
  const [bulkBag, setBulkBag] = useState(false)
  const [statusFor, setStatusFor] = useState<Row | null>(null)
  const [weighing, setWeighing] = useState<Shipment | null>(null)
  const [popup, setPopup] = useState<Shipment | null>(null)
  const [peek, setPeek] = useState<Shipment | null>(null)

  // Builds the query with every filter except (optionally) status, so status tabs can show counts.
  const term = q.trim().replace(/[%,()]/g, '')
  const [bagIds, setBagIds] = useState<string[]>([])
  useEffect(() => {
    if (term.length < 3) { setBagIds([]); return }
    supabase.from('bags').select('id').ilike('bag_code', `%${term}%`).limit(20)
      .then(({ data }) => setBagIds(((data as { id: string }[]) ?? []).map((b) => b.id)))
  }, [term])

  const build = useCallback((select: string, opts: { head?: boolean; skipStatus?: boolean } = {}) => {
    let qb = supabase.from('shipments').select(select, { count: 'exact', head: opts.head })
    if (term) {
      const ors = SEARCH_COLS.map((c) => `${c}.ilike.%${c === 'awb_number' ? term.split('-')[0] : term}%`)
      if (bagIds.length) ors.push(`bag_id.in.(${bagIds.join(',')})`)
      qb = qb.or(ors.join(','))
    }
    if (status && !opts.skipStatus) qb = qb.eq('status', status)
    const [f, t] = dateRange(preset, from, to)
    if (f) qb = qb.gte('booking_date', f)
    if (t) qb = qb.lte('booking_date', t)
    if (bagF === 'yes') qb = qb.not('bag_id', 'is', null)
    if (bagF === 'no') qb = qb.is('bag_id', null)
    if (mode) qb = qb.eq('transport_mode', mode)
    if (pay) qb = qb.eq('payment_mode', pay)
    if (inv) qb = qb.eq('invoice_finalized', inv === 'final')
    if (review) qb = qb.eq('needs_review', true)
    if (loc) qb = qb.eq('location_id', loc)
    return qb
  }, [term, bagIds, status, preset, from, to, bagF, mode, pay, inv, review, loc])

  const load = useCallback(async () => {
    setLoading(true)
    let qb = build('*, payments(amount), bags(bag_code, status)')
    qb = sort === 'amount' ? qb.order('total_amount', { ascending: false }) : qb.order('created_at', { ascending: sort === 'old' })
    const { data, count } = await qb.range(page * pageSize, page * pageSize + pageSize - 1)
    setRows((data as unknown as Row[]) ?? []); setCount(count ?? 0); setLoading(false)
    // status tab counts
    const res = await Promise.all(['', ...STATUSES].map(async (st) => {
      let c = build('id', { head: true, skipStatus: true })
      if (st) c = c.eq('status', st)
      const { count } = await c
      return [st || 'all', count ?? 0] as const
    }))
    setCounts(Object.fromEntries(res))
  }, [build, page, pageSize, sort])

  useEffect(() => { const t = setTimeout(load, 300); return () => clearTimeout(t) }, [load])
  useEffect(() => { setPage(0); setSelected([]) }, [q, status, preset, from, to, bagF, mode, pay, inv, review, loc, pageSize])

  function clearAll() {
    setQ(''); setStatus(''); setPreset('all'); setFrom(''); setTo(''); setBagF(''); setMode(''); setPay(''); setInv(''); setReview(false); setLoc('')
  }

  async function exportCsv() {
    const qb = build('*, bags(bag_code)')
    const { data } = await qb.order('created_at', { ascending: false }).limit(5000)
    const list = (data as unknown as Row[]) ?? []
    const cols = ['awb_number', 'invoice_number', 'booking_date', 'status', 'sender_name', 'sender_phone', 'sender_city', 'receiver_name', 'receiver_phone', 'receiver_city',
      'receiver_pincode', 'transport_mode', 'payment_mode', 'pieces', 'actual_weight', 'chargeable_weight', 'taxable_value', 'total_amount', 'invoice_finalized', 'cod_amount'] as const
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csv = [[...cols, 'bag_code'].join(','), ...list.map((r) => [...cols.map((c) => esc(r[c])), esc(r.bags?.bag_code)].join(','))].join('\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    a.download = `shipments-${iso(new Date())}.csv`
    a.click()
  }

  const pages = Math.max(1, Math.ceil(count / pageSize))
  const allOnPage = rows.length > 0 && rows.every((r) => selected.includes(r.id))
  const toggle = (id: string) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  const chips: [string, () => void][] = []
  if (q) chips.push([`“${q}”`, () => setQ('')])
  if (preset !== 'all') chips.push([preset === 'custom' ? `${from || '…'} → ${to || '…'}` : DATE_LABEL[preset], () => setPreset('all')])
  if (bagF) chips.push([bagF === 'yes' ? 'In a bag' : 'No bag', () => setBagF('')])
  if (mode) chips.push([mode, () => setMode('')])
  if (pay) chips.push([pay, () => setPay('')])
  if (inv) chips.push([inv === 'final' ? 'Invoice final' : 'Estimate only', () => setInv('')])
  if (review) chips.push(['Needs details', () => setReview(false)])
  if (loc) chips.push([myLocations.find((l) => l.id === loc)?.name ?? 'Location', () => setLoc('')])
  const canEdit = hasJob('booking', 'accounts', 'quick_booking')

  return (
    <div className="space-y-4">
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Shipments</h1>
          <p className="text-sm text-slate-500">{count.toLocaleString('en-IN')} booking{count === 1 ? '' : 's'}{chips.length ? ' match your filters' : ''}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {hasJob('reports', 'accounts') && <button className="btn-ghost" onClick={exportCsv}><Ic.Download /> CSV</button>}
          {hasJob('booking', 'quick_booking') && <Link to="/quick-booking" className="btn-ghost"><Ic.Quick /> Quick</Link>}
          {hasJob('booking') && <Link to="/shipments/new" className="btn-primary"><Ic.Plus /> New booking</Link>}
        </div>
      </div>

      {/* search + filters */}
      <div className="card space-y-3 p-4">
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"><Ic.Search /> </span>
          <input className="input py-2.5 pl-9 text-base" placeholder="Search anything: AWB, box AWB, invoice, name, phone, email, city, PIN, GSTIN, bag code, carrier tracking…"
            value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="input w-auto" value={preset} onChange={(e) => setPreset(e.target.value as DatePreset)}>
            {(Object.keys(DATE_LABEL) as DatePreset[]).map((p) => <option key={p} value={p}>{DATE_LABEL[p]}</option>)}
          </select>
          {preset === 'custom' && (
            <>
              <input className="input w-auto" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              <span className="text-slate-400">→</span>
              <input className="input w-auto" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </>
          )}
          <div className="flex overflow-hidden rounded-lg border border-slate-300 text-sm">
            {([['', 'All bags'], ['yes', 'In a bag'], ['no', 'No bag']] as const).map(([k, l]) => (
              <button key={k} className={`px-3 py-2 ${bagF === k ? 'bg-ink text-white' : 'bg-white hover:bg-slate-50'}`} onClick={() => setBagF(k)}>{l}</button>
            ))}
          </div>
          <label className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-2 text-sm ${review ? 'border-amber-400 bg-amber-50 text-amber-900' : 'border-slate-300 bg-white'}`}>
            <input type="checkbox" className="hidden" checked={review} onChange={(e) => setReview(e.target.checked)} /><Ic.Quick /> Needs details
          </label>
          <button className="btn-ghost" onClick={() => setShowMore(!showMore)}><Ic.Filters /> More filters {showMore ? "▴" : "▾"}</button>
          <select className="input ml-auto w-auto" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="new">Newest first</option><option value="old">Oldest first</option><option value="amount">Highest amount</option>
          </select>
        </div>
        {showMore && (
          <div className="grid gap-2 border-t pt-3 sm:grid-cols-4">
            <select className="input" value={mode} onChange={(e) => setMode(e.target.value)}><option value="">Any transport mode</option>{MODES.map((m) => <option key={m}>{m}</option>)}</select>
            <select className="input" value={pay} onChange={(e) => setPay(e.target.value)}><option value="">Any payment mode</option>{PAYMENT_MODES.map((m) => <option key={m}>{m}</option>)}</select>
            <select className="input" value={inv} onChange={(e) => setInv(e.target.value as typeof inv)}><option value="">Invoice: any</option><option value="final">Invoice finalized</option><option value="estimate">Estimate only</option></select>
            {myLocations.length > 1
              ? <select className="input" value={loc} onChange={(e) => setLoc(e.target.value)}><option value="">All my locations</option>{myLocations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
              : <div />}
          </div>
        )}
        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {chips.map(([l, c]) => <Chip key={l} label={l} onClear={c} />)}
            <button className="text-xs text-slate-500 hover:text-ink" onClick={clearAll}>Clear all</button>
          </div>
        )}
      </div>

      {/* status tabs */}
      <div className="-mb-1 flex gap-1 overflow-x-auto pb-1">
        {['', ...STATUSES].map((st) => (
          <button key={st} onClick={() => setStatus(st)}
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${status === st ? 'bg-ink text-white shadow' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`}>
            {st || 'All'}
            <span className={`rounded-full px-1.5 text-xs ${status === st ? 'bg-white/20' : 'bg-slate-100 text-slate-500'}`}>{counts[st || 'all'] ?? '·'}</span>
          </button>
        ))}
      </div>

      {/* bulk bar */}
      {selected.length > 0 && (
        <div className="sticky top-2 z-20 flex flex-wrap items-center gap-3 rounded-xl bg-ink px-4 py-2.5 text-sm text-white shadow-lg">
          <b>{selected.length} selected</b>
          {hasJob('operations', 'booking') && <button className="rounded-lg bg-white/15 px-3 py-1 hover:bg-white/25" onClick={() => setBulkBag(true)}><Ic.Bag /> Add to bag</button>}
          <button className="ml-auto text-slate-300 hover:text-white" onClick={() => setSelected([])}>Clear selection</button>
        </div>
      )}

      {/* table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px]">
            <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 backdrop-blur">
              <tr>
                <th className="th w-8"><input type="checkbox" checked={allOnPage} onChange={() => setSelected(allOnPage ? selected.filter((id) => !rows.some((r) => r.id === id)) : [...new Set([...selected, ...rows.map((r) => r.id)])])} /></th>
                <th className="th">Consignment</th><th className="th">From → To</th><th className="th">Boxes · Weight</th>
                <th className="th">Bag ID</th><th className="th text-right">Amount</th><th className="th">Status</th><th className="th text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && !rows.length && <tr><td colSpan={8}><Spinner /></td></tr>}
              {rows.map((s) => (
                <tr key={s.id} className={`group transition hover:bg-brand-50/40 ${selected.includes(s.id) ? 'bg-brand-50/60' : ''} ${loading ? 'opacity-60' : ''}`}>
                  <td className="td"><input type="checkbox" checked={selected.includes(s.id)} onChange={() => toggle(s.id)} /></td>
                  <td className="td">
                    <button onClick={() => setPeek(s)} className="font-mono text-[15px] font-semibold text-ink hover:text-brand-600" title="Quick view">{s.awb_number}</button>
                    <div className="text-xs text-slate-400">{fmtDate(s.booking_date)} · {s.transport_mode}{s.service_type !== 'Standard' ? ` · ${s.service_type}` : ''}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {s.needs_review && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800"><Ic.Quick /> NEEDS DETAILS</span>}
                      {s.pickup_required && <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700">PICKUP</span>}
                      {s.payment_mode === 'COD' && <span className="rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-medium text-violet-700">COD {inr(s.cod_amount)}</span>}
                    </div>
                  </td>
                  <td className="td">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium">{s.sender_name}</div>
                        <div className="text-xs text-slate-500">{s.sender_city} · {s.sender_phone}</div>
                      </div>
                      <span className="pt-0.5 text-slate-300">→</span>
                      <div className="min-w-0">
                        <div className="truncate font-medium">{s.receiver_name}</div>
                        <div className="text-xs text-slate-500">{s.receiver_city} {s.receiver_pincode} · {s.receiver_phone}</div>
                      </div>
                    </div>
                    {s.billed_customer_id && <Link to={`/customers/${s.billed_customer_id}`} className="text-[11px] text-violet-700 hover:underline">Bill to {s.billing_company || s.billing_name}</Link>}
                  </td>
                  <td className="td whitespace-nowrap">
                    <b>{s.pieces}</b> box{s.pieces > 1 ? 'es' : ''}
                    <div className="text-xs text-slate-500">{s.needs_review || !s.invoice_finalized ? `${s.actual_weight} kg est.` : `${s.chargeable_weight} kg chg.`}</div>
                  </td>
                  <td className="td">
                    {s.bags
                      ? <Link to={`/bags/${s.bag_id}`} className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-2 py-1 font-mono text-xs font-semibold text-violet-700 ring-1 ring-violet-200 hover:bg-violet-100"><Ic.Bag /> {s.bags.bag_code}</Link>
                      : <span className="rounded-md border border-dashed border-slate-300 px-2 py-1 text-xs text-slate-400">No bag</span>}
                    {s.bags && s.bags.status !== 'Open' && <div className="mt-0.5 text-[11px] text-slate-400">{s.bags.status}</div>}
                  </td>
                  <td className="td text-right">
                    <div className={`font-semibold ${s.invoice_finalized ? '' : 'text-slate-500'}`}>
                      {s.invoice_finalized ? inr(s.total_amount) : Number(s.total_amount) > 0 ? `~${inr(s.total_amount)}` : 'TBC'}
                    </div>
                    <div className="text-[11px] text-slate-400">{s.payment_mode}</div>
                    <PayStatus s={s} />
                  </td>
                  <td className="td">
                    {s.bags && !BAG_RELEASED.includes(s.bags.status)
                      ? (
                        <Link to={`/bags/${s.bag_id}`} className="group/st inline-flex flex-col items-start gap-0.5" title={`Moves with bag ${s.bags.bag_code}. Update the bag until it is Received at the destination warehouse.`}>
                          <span className="inline-flex items-center gap-1"><StatusBadge status={s.status} /><Ic.Lock size={13} className="text-slate-400" /></span>
                          <span className="text-[10px] text-slate-400 group-hover/st:text-brand-600">via bag</span>
                        </Link>)
                      : hasJob('operations')
                        ? <button onClick={() => setStatusFor(s)} className="group/st inline-flex items-center gap-1" title="Update status"><StatusBadge status={s.status} /><Ic.Edit size={14} className="text-slate-300 group-hover/st:text-brand-600" /></button>
                        : <StatusBadge status={s.status} />}
                  </td>
                  <td className="td">
                    <div className="flex items-center justify-end gap-1">
                      <button className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" title="Quick view" onClick={() => setPeek(s)}><Ic.Eye size={19} /></button>
                      <a className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" title="Print labels" href={`/shipments/${s.id}/label`} target="_blank" rel="noreferrer"><Ic.Label size={19} /></a>
                      {canEdit && !s.invoice_finalized
                        ? <button className="btn btn-sm bg-amber-500 text-white hover:bg-amber-600" onClick={() => setWeighing(s)}><Ic.Weigh /> Finalize</button>
                        : <a className="btn-ghost btn-sm" href={`/shipments/${s.id}/invoice`} target="_blank" rel="noreferrer"><Ic.Print /> Invoice</a>}
                      {canEdit && <button className="btn-ghost btn-sm" onClick={() => setPopup(s)}>Edit</button>}
                      <Menu>
                        <button className={mi} onClick={() => setPeek(s)}><Ic.Eye /> Quick view</button>
                        <Link className={mi} to={`/shipments/${s.id}`}>↗ Open full page</Link>
                        <a className={mi} href={`/shipments/${s.id}/receipt`} target="_blank" rel="noreferrer"><Ic.Receipt /> Receipt</a>
                        {s.invoice_finalized
                          ? <a className={mi} href={`/shipments/${s.id}/invoice`} target="_blank" rel="noreferrer"><Ic.Print /> Tax invoice</a>
                          : <span className={`${mi} cursor-not-allowed text-slate-300`} title="Finalize first"><Ic.Print /> Tax invoice</span>}
                        <a className={mi} href={`/shipments/${s.id}/label`} target="_blank" rel="noreferrer"><Ic.Label /> Labels</a>
                        {canEdit && <button className={mi} onClick={() => setWeighing(s)}><Ic.Weigh /> {s.invoice_finalized ? 'View final value' : 'Weigh & finalize'}</button>}
                        <button className={mi} onClick={() => navigator.clipboard?.writeText(s.awb_number)}><Ic.Copy /> Copy AWB</button>
                      </Menu>
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && !rows.length && (
                <tr><td colSpan={8} className="p-12 text-center">
                  <div className="text-3xl"><Ic.Inbox /> </div>
                  <div className="mt-2 text-sm text-slate-500">No shipments match these filters.</div>
                  {chips.length > 0 && <button className="mt-2 text-sm text-brand-600" onClick={clearAll}>Clear filters</button>}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm">
          <div className="flex items-center gap-2 text-slate-500">
            Rows
            <select className="input w-auto py-1" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>{[25, 50, 100].map((n) => <option key={n}>{n}</option>)}</select>
            <span>{count ? `${page * pageSize + 1}–${Math.min(count, (page + 1) * pageSize)} of ${count}` : ''}</span>
          </div>
          <div className="flex gap-2">
            <button className="btn-ghost btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>← Prev</button>
            <span className="self-center text-slate-500">{page + 1} / {pages}</span>
            <button className="btn-ghost btn-sm" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next →</button>
          </div>
        </div>
      </div>

      {bulkBag && <BulkBagModal ids={selected} rows={rows} onClose={() => setBulkBag(false)} onDone={() => { setBulkBag(false); setSelected([]); load() }} />}
      {peek && <QuickView id={peek.id} awb={peek.awb_number} onClose={() => setPeek(null)} onChanged={load} />}
      {popup && <EditShipmentModal s={popup} onClose={() => setPopup(null)} onSaved={() => { setPopup(null); load() }} />}
      {weighing && <WeighModal s={weighing} onClose={() => setWeighing(null)} onSaved={() => { setWeighing(null); load() }} />}
      {statusFor && (
        <StatusModal shipmentId={statusFor.id} awb={statusFor.awb_number} current={statusFor.status}
          onClose={() => setStatusFor(null)} onSaved={() => { setStatusFor(null); load() }} />
      )}
    </div>
  )
}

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
      out.push(error ? `${error.message}` : `✓ ${awb}`)
    }
    setLog(out); setBusy(false)
    if (out.every((l) => l.startsWith('✓'))) onDone()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
      <div className="card w-full max-w-md space-y-3 p-6" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-semibold">Add {ids.length} booking(s) to a bag</h3>
        <select className="input" value={bag} onChange={(e) => setBag(e.target.value)}>
          <option value="">— Choose an open bag —</option>
          <option value="new">+ Create a new bag</option>
          {bags.map((b) => <option key={b.id} value={b.id}>{b.bag_code} · {b.destination ?? ''}</option>)}
        </select>
        {bag === 'new' && <input className="input" placeholder="Destination hub / city / PIN" value={newDest} onChange={(e) => setNewDest(e.target.value)} />}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={move} onChange={(e) => setMove(e.target.checked)} /> Move bookings already in another open bag</label>
        {log.length > 0 && <div className="max-h-40 overflow-auto rounded bg-slate-50 p-2 font-mono text-xs">{log.map((l, i) => <div key={i} className={l.startsWith('✓') ? 'text-emerald-700' : 'text-red-600'}>{l}</div>)}</div>}
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={log.length ? onDone : onClose}>{log.length ? 'Done' : 'Cancel'}</button>
          <button className="btn-primary" disabled={!bag || busy} onClick={run}>{busy ? 'Adding…' : 'Add to bag'}</button>
        </div>
      </div>
    </div>
  )
}