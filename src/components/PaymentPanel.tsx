// /home/claude/cargoflow/src/components/PaymentPanel.tsx
// Payment status of one booking: change payment mode, record / correct / remove payments,
// and send a Razorpay payment link for the balance.
import { useCallback, useEffect, useState } from 'react'
import { Check, Pencil, Trash2, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate, inr } from '../lib/charges'
import { PAYMENT_METHODS, PAYMENT_MODES, type Payment, type Shipment } from '../lib/types'
import { PAY_LABEL, PAY_STYLE, payInfo } from '../lib/shipmentRules'
import PayLinkSection, { type PayLinkShipment } from './PayLinkSection'

type S = Pick<Shipment, 'id' | 'awb_number' | 'status' | 'total_amount' | 'invoice_finalized' | 'payment_mode' | 'cod_amount'> & PayLinkShipment

const MODE_HINT: Record<string, string> = {
  Prepaid: 'Paid at the booking counter.',
  'To Pay': 'Receiver pays at delivery. Shows as due until collected.',
  COD: 'Freight as agreed; goods value collected from the receiver for the sender.',
  Credit: 'Billed to the customer account (B2B). Settled against their invoices.',
}
const today = () => new Date().toISOString().slice(0, 10)

export default function PaymentPanel({ s, onClose, onSaved }: { s: S; onClose: () => void; onSaved: () => void }) {
  const { hasJob } = useAuth()
  const canMode = hasJob('booking', 'accounts', 'quick_booking')
  const canAdd = hasJob('accounts', 'booking', 'operations')
  const canFix = hasJob('accounts')

  const [mode, setMode] = useState(s.payment_mode)
  const [payments, setPayments] = useState<Payment[]>([])
  const [loaded, setLoaded] = useState(false)
  const [amount, setAmount] = useState(0)
  const [method, setMethod] = useState('Cash')
  const [paidOn, setPaidOn] = useState(today())
  const [reference, setReference] = useState('')
  const [editing, setEditing] = useState<Payment | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [changed, setChanged] = useState(false)

  const load = useCallback(async () => {
    const { data } = await supabase.from('payments').select('*').eq('shipment_id', s.id).order('paid_on').order('created_at')
    const list = (data as Payment[]) ?? []
    setPayments(list); setLoaded(true)
    const info = payInfo({ ...s, payments: list, paid_amount: undefined })
    setAmount(info.balance)
  }, [s])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  })

  const info = payInfo({ ...s, payments, paid_amount: undefined })
  const close = () => (changed ? onSaved() : onClose())
  const done = async () => { setChanged(true); setError(''); await load() }

  async function changeMode(m: string) {
    if (m === mode || !canMode) return
    setBusy(true); setError('')
    const { error } = await supabase.from('shipments').update({ payment_mode: m }).eq('id', s.id)
    setBusy(false)
    if (error) return setError(error.message)
    setMode(m); setChanged(true)
  }

  async function add() {
    if (!(amount > 0)) return setError('Enter an amount greater than zero.')
    setBusy(true); setError('')
    const { error } = await supabase.from('payments').insert({
      shipment_id: s.id, amount, method, paid_on: paidOn, reference: reference || null,
      notes: mode === 'Prepaid' ? 'Paid at counter' : null,
    })
    setBusy(false)
    if (error) return setError(error.message)
    setReference(''); setPaidOn(today())
    await done()
  }

  async function saveEdit() {
    if (!editing || !(Number(editing.amount) > 0)) return setError('Enter an amount greater than zero.')
    setBusy(true); setError('')
    const { error } = await supabase.from('payments').update({
      amount: Number(editing.amount), method: editing.method, paid_on: editing.paid_on, reference: editing.reference || null,
    }).eq('id', editing.id)
    setBusy(false)
    if (error) return setError(error.message)
    setEditing(null)
    await done()
  }

  async function remove(p: Payment) {
    if (!confirm(`Remove the ${inr(p.amount)} ${p.method} payment of ${fmtDate(p.paid_on)}? Its cash-flow entry is removed too.`)) return
    setBusy(true); setError('')
    const { error } = await supabase.from('payments').delete().eq('id', p.id)
    setBusy(false)
    if (error) return setError(error.message)
    await done()
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30" onClick={close}>
      <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {/* header */}
        <div className="flex items-start justify-between border-b px-5 py-4">
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-slate-400">Payment</div>
            <div className="font-mono text-lg font-semibold">{s.awb_number}</div>
          </div>
          <button className="grid h-9 w-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" onClick={close} title="Close (Esc)"><X size={20} /></button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {/* summary */}
          <div>
            <div className="flex items-center justify-between">
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${PAY_STYLE[info.state]}`}>{PAY_LABEL[info.state]}</span>
              {info.estimate && info.total > 0 && <span className="text-xs text-amber-700">Estimate: invoice not final yet</span>}
            </div>
            <div className="mt-3 grid grid-cols-3 divide-x rounded-xl border">
              <Stat label="Total" value={info.total > 0 ? `${info.estimate ? '~' : ''}${inr(info.total)}` : 'TBC'} />
              <Stat label="Received" value={inr(info.paid)} tone="text-emerald-700" />
              <Stat label="Balance" value={inr(info.balance)} tone={info.balance > 0 ? 'text-rose-600' : 'text-slate-400'} />
            </div>
            {Number(s.cod_amount) > 0 && <p className="mt-2 text-xs text-violet-700">COD of {inr(s.cod_amount)} (goods value) is collected for the sender and isn't part of this balance.</p>}
          </div>

          {/* payment mode */}
          <div>
            <div className="label">Payment mode</div>
            <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1">
              {PAYMENT_MODES.map((m) => (
                <button key={m} disabled={!canMode || busy} onClick={() => changeMode(m)}
                  className={`rounded-lg px-2 py-1.5 text-sm font-medium transition ${mode === m ? 'bg-white text-ink shadow-sm' : 'text-slate-500 hover:text-ink'} disabled:cursor-default`}>{m}</button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-slate-500">{MODE_HINT[mode]}</p>
          </div>

          {/* payments */}
          <div>
            <div className="label">Payments received</div>
            {!loaded ? <p className="text-sm text-slate-400">Loading…</p> : payments.length === 0 ? (
              <p className="rounded-lg border border-dashed p-3 text-center text-sm text-slate-400">Nothing received yet.</p>
            ) : (
              <ul className="divide-y rounded-xl border">
                {payments.map((p) => editing?.id === p.id ? (
                  <li key={p.id} className="space-y-2 bg-slate-50 p-3">
                    <div className="grid grid-cols-2 gap-2">
                      <input className="input" type="number" min={0} step="0.01" value={editing.amount} onChange={(e) => setEditing({ ...editing, amount: Number(e.target.value) })} />
                      <input className="input" type="date" value={editing.paid_on} onChange={(e) => setEditing({ ...editing, paid_on: e.target.value })} />
                      <select className="input" value={editing.method} onChange={(e) => setEditing({ ...editing, method: e.target.value })}>{[...PAYMENT_METHODS, ...(PAYMENT_METHODS.includes(editing.method as never) ? [] : [editing.method])].map((m) => <option key={m}>{m}</option>)}</select>
                      <input className="input" placeholder="Reference" value={editing.reference ?? ''} onChange={(e) => setEditing({ ...editing, reference: e.target.value })} />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button className="btn-ghost btn-sm" onClick={() => setEditing(null)}>Cancel</button>
                      <button className="btn-primary btn-sm" disabled={busy} onClick={saveEdit}><Check size={14} /> Save</button>
                    </div>
                  </li>
                ) : (
                  <li key={p.id} className="flex items-center gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium">{p.method}{p.reference && <span className="font-normal text-slate-500"> · {p.reference}</span>}</div>
                      <div className="text-xs text-slate-400">{fmtDate(p.paid_on)}{p.notes && ` · ${p.notes}`}</div>
                    </div>
                    <div className="font-semibold text-emerald-700">{inr(p.amount)}</div>
                    {canFix && (
                      <div className="flex">
                        <button className="grid h-7 w-7 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-ink" title="Correct" onClick={() => setEditing({ ...p })}><Pencil size={14} /></button>
                        <button className="grid h-7 w-7 place-items-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Remove" onClick={() => remove(p)}><Trash2 size={14} /></button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {!canFix && payments.length > 0 && <p className="mt-1 text-xs text-slate-400">Only Accounts can correct or remove a payment.</p>}
          </div>

          {/* online payment link (Razorpay) */}
          {s.status !== 'Cancelled' && (info.balance > 0 || payments.some((p) => p.method === 'Razorpay')) && (
            <PayLinkSection s={{ ...s, payment_mode: mode }} balance={info.estimate ? 0 : info.balance} onPaid={done} />
          )}

          {/* record */}
          {canAdd && s.status !== 'Cancelled' && (
            <div className="space-y-3 rounded-xl border p-4">
              <div className="flex items-center justify-between">
                <div className="font-medium">Record a payment</div>
                {info.balance > 0 && amount !== info.balance && <button className="text-xs text-brand-600 hover:underline" onClick={() => setAmount(info.balance)}>Full balance {inr(info.balance)}</button>}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="label">Amount (₹)</span>
                  <input className="input text-lg font-semibold" type="number" min={0} step="0.01" value={amount || ''} onChange={(e) => setAmount(Number(e.target.value))} /></label>
                <label className="block"><span className="label">Date</span>
                  <input className="input" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></label>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {PAYMENT_METHODS.map((m) => (
                  <button key={m} onClick={() => setMethod(m)}
                    className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${method === m ? 'bg-ink text-white ring-ink' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50'}`}>{m}</button>
                ))}
              </div>
              {method !== 'Cash' && <input className="input" placeholder="Reference / UTR / cheque no. (optional)" value={reference} onChange={(e) => setReference(e.target.value)} />}
              {amount > info.balance && info.balance > 0 && <p className="text-xs text-amber-700">That's more than the balance of {inr(info.balance)}.</p>}
              <button className="btn-primary w-full justify-center" disabled={busy || !(amount > 0)} onClick={add}>
                {busy ? 'Saving…' : `Record ${amount > 0 ? inr(amount) : 'payment'}`}
              </button>
              <p className="text-center text-[11px] text-slate-400">Goes into the cash flow automatically.</p>
            </div>
          )}
          {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value, tone = '' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="px-3 py-2.5 text-center">
      <div className="text-[11px] uppercase tracking-wide text-slate-400">{label}</div>
      <div className={`mt-0.5 font-semibold ${tone}`}>{value}</div>
    </div>
  )
}