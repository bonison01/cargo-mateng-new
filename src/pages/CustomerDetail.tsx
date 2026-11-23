// /home/claude/cargoflow/src/pages/CustomerDetail.tsx
import { Ic } from '../components/icons'
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate, inr } from '../lib/charges'
import type { CustomerBalance, InvoiceBalance, Payment } from '../lib/types'
import { Section, Spinner, StatusBadge } from '../components/ui'
import PaymentModal from '../components/PaymentModal'
import CustomerFormModal from '../components/CustomerFormModal'
import { Download, FileText, Receipt } from 'lucide-react'

/** Download links for one booking. Each opens the printable page; "Print / Save PDF" there saves it. */
function Downloads({ id, paid }: { id: string; paid: boolean }) {
  return (
    <div className="flex justify-end gap-1.5">
      <a className="btn-ghost btn-sm" href={`/shipments/${id}/invoice`} target="_blank" rel="noreferrer" title="Tax invoice (print or save as PDF)"><FileText size={14} /> Invoice</a>
      <a className={`btn-sm ${paid ? 'btn-primary' : 'btn-ghost'}`} href={`/shipments/${id}/receipt`} target="_blank" rel="noreferrer"
        title={paid ? 'Paid receipt (print or save as PDF)' : 'Receipt showing amount paid so far'}><Receipt size={14} /> {paid ? 'Paid receipt' : 'Receipt'}</a>
    </div>
  )
}

const today = () => new Date().toISOString().slice(0, 10)

function PayBadge({ inv }: { inv: InvoiceBalance }) {
  const bal = Number(inv.balance)
  if (bal <= 0) return <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700">Paid</span>
  if (inv.due_date < today()) return <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">Overdue</span>
  if (Number(inv.paid) > 0) return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Partial</span>
  return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">Unpaid</span>
}

export default function CustomerDetail() {
  const { id } = useParams()
  const { hasJob } = useAuth()
  const [c, setC] = useState<CustomerBalance | null>(null)
  const [invoices, setInvoices] = useState<InvoiceBalance[]>([])
  const [payments, setPayments] = useState<Payment[]>([])
  const [filter, setFilter] = useState<'all' | 'open' | 'paid'>('open')
  const [paying, setPaying] = useState(false)
  const [editing, setEditing] = useState(false)

  const load = useCallback(async () => {
    const [a, b, p] = await Promise.all([
      supabase.from('customer_balances').select('*').eq('id', id).single(),
      supabase.from('invoice_balances').select('*').eq('customer_id', id).order('booking_date', { ascending: false }),
      supabase.from('payments').select('*').eq('customer_id', id).order('paid_on', { ascending: false }),
    ])
    setC(a.data as CustomerBalance); setInvoices((b.data as InvoiceBalance[]) ?? []); setPayments((p.data as Payment[]) ?? [])
  }, [id])
  useEffect(() => { load() }, [load])

  async function deletePayment(p: Payment) {
    if (!confirm(`Delete payment of ${inr(p.amount)} on ${fmtDate(p.paid_on)}?`)) return
    const { error } = await supabase.from('payments').delete().eq('id', p.id)
    if (error) alert(error.message); else load()
  }

  if (!c) return <Spinner />
  const shown = invoices.filter((i) => filter === 'all' || (filter === 'open' ? Number(i.balance) > 0 : Number(i.balance) <= 0))
  const count = (f: 'all' | 'open' | 'paid') => invoices.filter((i) => f === 'all' || (f === 'open' ? Number(i.balance) > 0 : Number(i.balance) <= 0)).length
  const invNo = (sid: string | null) => invoices.find((i) => i.shipment_id === sid)?.invoice_number

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="card flex flex-wrap items-start justify-between gap-4 p-4 sm:p-5">
        <div>
          <div className="text-xs text-slate-500">{c.customer_code} · {c.customer_type}{!c.is_active && ' · inactive'}</div>
          <h1 className="text-2xl font-bold">{c.company || c.name}</h1>
          <p className="text-sm text-slate-600">{c.company && `${c.name} · `}<Ic.Phone /> {c.phone}{c.email && ` · ${c.email}`}</p>
          <p className="text-sm text-slate-500">{[c.address, c.city, c.state, c.pincode].filter(Boolean).join(', ')}{c.gstin && ` · GSTIN ${c.gstin}`}</p>
        </div>
        <div className="flex gap-2">
          {hasJob('booking', 'accounts') && <button className="btn-ghost" onClick={() => setEditing(true)}>Edit</button>}
          {hasJob('accounts', 'booking') && <button className="btn-primary" onClick={() => setPaying(true)}><Ic.Plus /> Record payment</button>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 lg:gap-4">
        {[
          ['Invoices', String(c.invoice_count), ''],
          ['Billed', inr(c.billed), ''],
          ['Paid', inr(c.paid), 'text-emerald-700'],
          ['Due', inr(c.due), Number(c.due) > 0 ? 'text-amber-700' : ''],
          ['Overdue', inr(c.overdue), Number(c.overdue) > 0 ? 'text-red-600' : ''],
        ].map(([l, v, tone]) => (
          <div key={l} className="card p-4"><div className="text-xs uppercase text-slate-500">{l}</div><div className={`mt-1 text-xl font-bold ${tone}`}>{v}</div></div>
        ))}
      </div>
      <p className="-mt-3 text-xs text-slate-500">
        Credit terms: {c.credit_days} days{Number(c.credit_limit) > 0 ? ` · limit ${inr(c.credit_limit)} (${inr(Math.max(0, Number(c.credit_limit) - Number(c.due)))} available)` : ' · no limit'}
      </p>

      <Section title="Invoices" right={
        <div className="flex gap-1">
          {(['open', 'paid', 'all'] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)}
              className={`rounded-full px-3 py-1 text-sm font-medium capitalize ring-1 transition ${filter === f ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-200'}`}>
              {f}<span className={`ml-1 text-xs ${filter === f ? 'text-white/70' : 'text-slate-400'}`}>{count(f)}</span>
            </button>
          ))}
        </div>}>
        {/* desktop */}
        <div className="hidden lg:block">
          <table className="w-full">
            <thead><tr><th className="th">Invoice / AWB</th><th className="th">Date</th><th className="th">Due by</th><th className="th">Route</th>
              <th className="th">Shipment</th><th className="th text-right">Amount</th><th className="th text-right">Paid</th><th className="th text-right">Balance</th><th className="th text-right">Download</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((i) => (
                <tr key={i.shipment_id}>
                  <td className="td whitespace-nowrap"><Link className="font-medium text-brand-600 hover:underline" to={`/shipments/${i.shipment_id}`}>{i.invoice_number || 'Estimate'}</Link><div className="font-mono text-xs text-slate-500">{i.awb_number}</div></td>
                  <td className="td whitespace-nowrap">{fmtDate(i.booking_date)}</td>
                  <td className="td whitespace-nowrap">{fmtDate(i.due_date)}</td>
                  <td className="td">{i.sender_city} → {i.receiver_city}</td>
                  <td className="td"><StatusBadge status={i.status} /></td>
                  <td className="td text-right tabular-nums">{inr(i.total_amount)}</td>
                  <td className="td text-right tabular-nums text-emerald-700">{inr(i.paid)}</td>
                  <td className="td text-right tabular-nums"><b>{inr(i.balance)}</b> <div><PayBadge inv={i} /></div></td>
                  <td className="td"><Downloads id={i.shipment_id} paid={Number(i.balance) <= 0} /></td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={9} className="p-8 text-center text-sm text-slate-400">No invoices here.</td></tr>}
            </tbody>
          </table>
        </div>
        {/* phones */}
        <ul className="-mx-4 divide-y divide-slate-100 sm:-mx-5 lg:hidden">
          {shown.map((i) => (
            <li key={i.shipment_id} className="px-4 py-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link className="font-medium text-brand-600" to={`/shipments/${i.shipment_id}`}>{i.invoice_number || 'Estimate'}</Link>
                  <div className="text-xs text-slate-500"><span className="font-mono">{i.awb_number}</span> · {fmtDate(i.booking_date)}</div>
                  <div className="mt-0.5 truncate text-sm">{i.sender_city} → {i.receiver_city}</div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-semibold tabular-nums">{inr(i.total_amount)}</div>
                  <PayBadge inv={i} />
                  {Number(i.balance) > 0 && Number(i.paid) > 0 && <div className="text-[11px] text-slate-500">{inr(i.balance)} left</div>}
                </div>
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-2">
                <StatusBadge status={i.status} />
                <Downloads id={i.shipment_id} paid={Number(i.balance) <= 0} />
              </div>
            </li>
          ))}
          {!shown.length && <li className="p-8 text-center text-sm text-slate-400">No invoices here.</li>}
        </ul>
      </Section>

      <Section title="Payments received">
        <div className="hidden lg:block">
          <table className="w-full">
            <thead><tr><th className="th">Date</th><th className="th">Against</th><th className="th">Method</th><th className="th">Reference</th><th className="th text-right">Amount</th><th className="th text-right">Download</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="td whitespace-nowrap">{fmtDate(p.paid_on)}</td>
                  <td className="td">{p.shipment_id ? <Link to={`/shipments/${p.shipment_id}`} className="hover:text-brand-600">{invNo(p.shipment_id) ?? 'Invoice'}</Link> : <span className="text-slate-500">On account</span>}{p.notes && <div className="text-xs text-slate-400">{p.notes}</div>}</td>
                  <td className="td">{p.method}</td>
                  <td className="td">{p.reference || '—'}</td>
                  <td className="td text-right font-medium tabular-nums">{inr(p.amount)}</td>
                  <td className="td text-right">{p.shipment_id
                    ? <a className="btn-ghost btn-sm" href={`/shipments/${p.shipment_id}/receipt`} target="_blank" rel="noreferrer" title="Payment receipt (print or save as PDF)"><Download size={14} /> Receipt</a>
                    : <span className="text-xs text-slate-300">—</span>}</td>
                  <td className="td text-right">{hasJob('accounts') && <button className="text-xs text-red-500 hover:underline" onClick={() => deletePayment(p)}>Delete</button>}</td>
                </tr>
              ))}
              {!payments.length && <tr><td colSpan={7} className="p-6 text-center text-sm text-slate-400">No payments yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <ul className="-mx-4 divide-y divide-slate-100 sm:-mx-5 lg:hidden">
          {payments.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{p.shipment_id ? invNo(p.shipment_id) ?? 'Invoice' : 'On account'}</div>
                <div className="truncate text-xs text-slate-500">{fmtDate(p.paid_on)} · {p.method}{p.reference && ` · ${p.reference}`}</div>
              </div>
              <div className="shrink-0 text-right font-semibold tabular-nums text-emerald-700">{inr(p.amount)}</div>
              {p.shipment_id && <a className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-600" href={`/shipments/${p.shipment_id}/receipt`} target="_blank" rel="noreferrer" title="Receipt"><Download size={16} /></a>}
            </li>
          ))}
          {!payments.length && <li className="p-6 text-center text-sm text-slate-400">No payments yet.</li>}
        </ul>
      </Section>

      {paying && <PaymentModal customerId={c.id} invoices={invoices} onClose={() => setPaying(false)} onSaved={() => { setPaying(false); load() }} />}
      {editing && <CustomerFormModal customer={c} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load() }} />}
    </div>
  )
}