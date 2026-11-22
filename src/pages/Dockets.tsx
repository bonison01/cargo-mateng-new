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
    if (status) qb = qb.eq('status', status)
    const t = q.trim().replace(/[%,()]/g, '')
    if (t) qb = qb.or(`docket_no.ilike.%${t}%,carrier.ilike.%${t}%,carrier_invoice_no.ilike.%${t}%,flight_no.ilike.%${t}%`)
    const { data } = await qb
    setRows((data as DocketSummary[]) ?? [])
  }, [status, q])
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t) }, [load])

  const unpaid = (rows ?? []).filter((r) => r.status === 'Open' || r.status === 'Billed').reduce((a, r) => a + Number(r.amount_payable), 0)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold">Dockets</h1><p className="text-sm text-slate-500">Each docket is the carrier's number for the bags handed to them together, and what we owe them.</p></div>
        {canEdit && <button className="btn-primary" onClick={() => setCreating(true)}><Plus size={17} /> New docket</button>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex gap-1 rounded-xl bg-white p-1 ring-1 ring-slate-200">
          {['', 'Open', 'Billed', 'Paid', 'Cancelled'].map((s) => (
            <button key={s} onClick={() => setStatus(s)} className={`rounded-lg px-3 py-1.5 text-sm ${status === s ? 'bg-ink text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{s || 'All'}</button>
          ))}
        </div>
        <div className="relative"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input w-72 pl-9" placeholder="Docket, carrier, invoice, flight…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {unpaid > 0 && <span className="ml-auto rounded-full bg-amber-50 px-3 py-1 text-sm text-amber-900">Unpaid to carriers: <b>{inr(unpaid)}</b></span>}
      </div>

      {!rows ? <Spinner /> : !rows.length ? (
        <Empty icon={<Plane size={22} />} title="No dockets yet" text="When you hand bags to an airline or cargo agent, create a docket with their docket number and add the bags."
          action={canEdit ? <button className="btn-primary btn-sm" onClick={() => setCreating(true)}><Plus size={16} /> New docket</button> : undefined} />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[900px]">
            <thead className="bg-slate-50"><tr>
              <th className="th">Docket</th><th className="th">Carrier</th><th className="th">Route</th><th className="th text-right">Bags</th>
              <th className="th text-right">Bookings</th><th className="th text-right">Payable</th><th className="th">Status</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((d) => (
                <tr key={d.id} className="cursor-pointer hover:bg-slate-50" onClick={() => nav(`/dockets/${d.id}`)}>
                  <td className="td"><Link to={`/dockets/${d.id}`} className="font-mono font-semibold text-brand-600">{d.docket_no}</Link><div className="text-xs text-slate-400">{fmtDate(d.docket_date)}</div></td>
                  <td className="td">{d.carrier}{d.flight_no && <div className="text-xs text-slate-500">{d.flight_no}</div>}</td>
                  <td className="td">{[d.origin, d.destination].filter(Boolean).join(' → ') || '—'}</td>
                  <td className="td text-right font-medium">{d.bag_count}</td>
                  <td className="td text-right">{d.booking_count}</td>
                  <td className="td text-right font-semibold">{inr(d.amount_payable)}{d.carrier_invoice_no && <div className="text-xs font-normal text-slate-400">inv {d.carrier_invoice_no}</div>}</td>
                  <td className="td"><span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${DOCKET_STYLE[d.status]}`}>{d.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && <DocketDrawer docket={{}} onClose={() => setCreating(false)} onDone={(id) => nav(`/dockets/${id}`)} />}
    </div>
  )
}