// /home/claude/cargoflow/src/pages/Dockets.tsx
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Plane, Plus, Search } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate, inr } from '../lib/charges'
import type { Docket, DocketSummary } from '../lib/types'
import { Spinner } from '../components/ui'
import { Drawer, Empty } from '../components/settings-ui'

export const DOCKET_STYLE: Record<Docket['status'], string> = {
  Open: 'bg-sky-100 text-sky-700', Billed: 'bg-amber-100 text-amber-800', Paid: 'bg-emerald-100 text-emerald-700', Cancelled: 'bg-slate-200 text-slate-500',
}
export const CARRIERS = ['IndiGo CarGo', 'Air India Cargo', 'SpiceXpress', 'Akasa Air Cargo', 'Blue Dart Aviation', 'Vistara Cargo']

export function DocketDrawer({ docket, onClose, onDone }: { docket: Partial<Docket>; onClose: () => void; onDone: (id: string) => void }) {
  const [d, setD] = useState({
    docket_no: docket.docket_no ?? '', carrier: docket.carrier ?? '', carrier_invoice_no: docket.carrier_invoice_no ?? '',
    docket_date: docket.docket_date ?? new Date().toISOString().slice(0, 10), origin: docket.origin ?? '', destination: docket.destination ?? '',
    flight_no: docket.flight_no ?? '', charged_weight: docket.charged_weight?.toString() ?? '', amount_payable: docket.amount_payable?.toString() ?? '',
    status: docket.status ?? 'Open', notes: docket.notes ?? '',
  })
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const locked = docket.status === 'Paid'
  async function save() {
    if (!d.docket_no || !d.carrier) return setError('Docket number and carrier are required')
    setBusy(true)
    const row = {
      ...d, docket_no: d.docket_no.trim().toUpperCase(), carrier_invoice_no: d.carrier_invoice_no || null, origin: d.origin || null, destination: d.destination || null,
      flight_no: d.flight_no || null, charged_weight: d.charged_weight ? Number(d.charged_weight) : null, amount_payable: Number(d.amount_payable || 0), notes: d.notes || null,
    }
    const res = docket.id ? await supabase.from('dockets').update(row).eq('id', docket.id).select('id').single() : await supabase.from('dockets').insert(row).select('id').single()
    setBusy(false)
    if (res.error) setError(res.error.message.includes('duplicate') ? `Docket ${row.docket_no} already exists` : res.error.message)
    else onDone(res.data.id as string)
  }
  const f = (k: keyof typeof d, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, cls = '') => (
    <label className={`block ${cls}`}><span className="label">{label}</span><input className="input" disabled={locked} value={d[k]} onChange={(e) => setD({ ...d, [k]: e.target.value })} {...props} /></label>
  )
  return (
    <Drawer title={docket.id ? `Edit docket ${docket.docket_no}` : 'New docket'} subtitle="The carrier's docket number for a group of bags handed over together." onClose={onClose}
      footer={<>{error && <span className="mr-auto text-sm text-red-600">{error}</span>}<button className="btn-ghost" onClick={onClose}>Cancel</button>
        {!locked && <button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save docket'}</button>}</>}>
      {locked && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">This docket is paid and can't be edited.</p>}
      <div className="grid grid-cols-2 gap-3">
        {f('docket_no', 'Docket / AWB number (from carrier)', { className: 'input font-mono uppercase text-lg', placeholder: 'e.g. 312-45678901', autoFocus: !docket.id })}
        <label className="block"><span className="label">Carrier</span>
          <input className="input" list="carriers" disabled={locked} value={d.carrier} onChange={(e) => setD({ ...d, carrier: e.target.value })} placeholder="Airline / cargo agent" />
          <datalist id="carriers">{CARRIERS.map((c) => <option key={c} value={c} />)}</datalist></label>
        {f('docket_date', 'Docket date', { type: 'date' })}
        {f('flight_no', 'Flight / vehicle no.', { placeholder: '6E 2341' })}
        {f('origin', 'From', { placeholder: 'DEL' })}
        {f('destination', 'To', { placeholder: 'IMF' })}
      </div>
      <div className="rounded-xl bg-slate-50 p-4">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Carrier bill</div>
        <div className="grid grid-cols-2 gap-3">
          {f('carrier_invoice_no', 'Carrier invoice no.')}
          {f('charged_weight', 'Charged weight (kg)', { type: 'number', min: 0, step: '0.01' })}
          <label className="col-span-2 block"><span className="label">Amount payable by us (₹)</span>
            <input className="input text-xl font-bold" type="number" min={0} disabled={locked} value={d.amount_payable} onChange={(e) => setD({ ...d, amount_payable: e.target.value })} /></label>
        </div>
      </div>
      <label className="block"><span className="label">Status</span>
        <select className="input" disabled={locked} value={d.status} onChange={(e) => setD({ ...d, status: e.target.value as Docket['status'] })}>
          <option value="Open">Open (bags being added)</option><option value="Billed">Billed (carrier invoice received)</option><option value="Cancelled">Cancelled</option>
        </select>
        <span className="mt-1 block text-xs text-slate-500">"Paid" is set by Accounts with the Mark paid button, which also records the expense in cash flow.</span></label>
      {f('notes', 'Notes')}
    </Drawer>
  )
}

export default function Dockets() {
  const { hasJob } = useAuth()
  const nav = useNavigate()
  const [rows, setRows] = useState<DocketSummary[] | null>(null)
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)
  const canEdit = hasJob('dockets')

  const load = useCallback(async () => {
    let qb = supabase.from('docket_summary').select('*').order('docket_date', { ascending: false }).limit(300)
    const t = q.trim().replace(/[%,()]/g, '')
    if (t) qb = qb.or(`docket_no.ilike.%${t}%,carrier.ilike.%${t}%,carrier_invoice_no.ilike.%${t}%,flight_no.ilike.%${t}%`)
    const { data } = await qb
    setRows((data as DocketSummary[]) ?? [])
  }, [q])
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t) }, [load])

  const all = rows ?? []
  const list = status ? all.filter((r) => r.status === status) : all
  const unpaid = all.filter((r) => r.status === 'Open' || r.status === 'Billed')
  const unpaidAmt = unpaid.reduce((a, r) => a + Number(r.amount_payable), 0)
  const paidAmt = all.filter((r) => r.status === 'Paid').reduce((a, r) => a + Number(r.amount_payable), 0)

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1>Dockets</h1>
          <p className="truncate text-sm text-slate-500">The carrier's number for bags handed over together, and what we owe them.</p>
        </div>
        {canEdit && <button className="btn-primary shrink-0" onClick={() => setCreating(true)}><Plus size={16} /> <span className="hidden sm:inline">New docket</span><span className="sm:hidden">New</span></button>}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card p-4"><div className="text-xs font-medium text-slate-500">Unpaid to carriers</div><div className="mt-1 text-lg font-semibold tabular-nums text-amber-700 sm:text-xl">{inr(unpaidAmt)}</div><div className="text-xs text-slate-400">{unpaid.length} dockets</div></div>
        <div className="card p-4"><div className="text-xs font-medium text-slate-500">Paid</div><div className="mt-1 text-lg font-semibold tabular-nums text-emerald-700 sm:text-xl">{inr(paidAmt)}</div><div className="text-xs text-slate-400">in this list</div></div>
        <div className="card hidden p-4 lg:block"><div className="text-xs font-medium text-slate-500">Bags on dockets</div><div className="mt-1 text-xl font-semibold tabular-nums">{all.reduce((a, r) => a + Number(r.bag_count), 0)}</div></div>
        <div className="card hidden p-4 lg:block"><div className="text-xs font-medium text-slate-500">Bookings inside</div><div className="mt-1 text-xl font-semibold tabular-nums">{all.reduce((a, r) => a + Number(r.booking_count), 0)}</div></div>
      </div>

      <div className="space-y-3">
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
          {['', 'Open', 'Billed', 'Paid', 'Cancelled'].map((st) => (
            <button key={st} onClick={() => setStatus(st)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition ${status === st ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300'}`}>
              {st || 'All'}<span className={`text-xs ${status === st ? 'text-white/70' : 'text-slate-400'}`}>{st ? all.filter((r) => r.status === st).length : all.length}</span>
            </button>
          ))}
        </div>
        <div className="relative"><Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-10" placeholder="Docket, carrier, invoice, flight…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>

      {!rows ? <Spinner /> : !list.length ? (
        <Empty icon={<Plane size={22} />} title={all.length ? 'Nothing here' : 'No dockets yet'} text="When you hand bags to an airline or cargo agent, create a docket with their docket number and add the bags."
          action={canEdit ? <button className="btn-primary btn-sm" onClick={() => setCreating(true)}><Plus size={16} /> New docket</button> : undefined} />
      ) : (
        <div className="card overflow-hidden">
          <table className="hidden w-full lg:table">
            <thead><tr>
              <th className="th pl-5">Docket</th><th className="th">Carrier</th><th className="th">Route</th><th className="th text-right">Bags</th>
              <th className="th text-right">Bookings</th><th className="th text-right">Payable</th><th className="th pr-5">Status</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((d) => (
                <tr key={d.id} className="cursor-pointer" onClick={() => nav(`/dockets/${d.id}`)}>
                  <td className="td pl-5"><Link to={`/dockets/${d.id}`} className="font-mono font-semibold hover:text-brand-600">{d.docket_no}</Link><div className="text-xs text-slate-400">{fmtDate(d.docket_date)}</div></td>
                  <td className="td">{d.carrier}{d.flight_no && <div className="text-xs text-slate-500">{d.flight_no}</div>}</td>
                  <td className="td">{[d.origin, d.destination].filter(Boolean).join(' → ') || '—'}</td>
                  <td className="td text-right font-medium tabular-nums">{d.bag_count}</td>
                  <td className="td text-right tabular-nums">{d.booking_count}</td>
                  <td className="td text-right font-semibold tabular-nums">{inr(d.amount_payable)}{d.carrier_invoice_no && <div className="text-xs font-normal text-slate-400">inv {d.carrier_invoice_no}</div>}</td>
                  <td className="td pr-5"><span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${DOCKET_STYLE[d.status]}`}>{d.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="divide-y divide-slate-100 lg:hidden">
            {list.map((d) => (
              <li key={d.id}>
                <Link to={`/dockets/${d.id}`} className="block px-4 py-3.5 active:bg-slate-50">
                  <div className="flex items-center gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-700"><Plane size={18} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-mono font-semibold">{d.docket_no}</span>
                      <span className="block truncate text-xs text-slate-500">{d.carrier}{d.flight_no && ` · ${d.flight_no}`} · {fmtDate(d.docket_date)}</span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${DOCKET_STYLE[d.status]}`}>{d.status}</span>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between pl-[52px] text-xs text-slate-500">
                    <span>{[d.origin, d.destination].filter(Boolean).join(' → ') || 'No route'} · <b className="text-ink">{d.bag_count}</b> bags · <b className="text-ink">{d.booking_count}</b> bookings</span>
                    <span className="text-sm font-semibold tabular-nums text-ink">{inr(d.amount_payable)}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {creating && <DocketDrawer docket={{}} onClose={() => setCreating(false)} onDone={(id) => nav(`/dockets/${id}`)} />}
    </div>
  )
}