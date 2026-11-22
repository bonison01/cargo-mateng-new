// /home/claude/cargoflow/src/components/PaymentModal.tsx
import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { inr } from '../lib/charges'
import { PAYMENT_METHODS, type InvoiceBalance } from '../lib/types'

interface Props {
  customerId?: string | null
  invoices?: InvoiceBalance[]      // open invoices to choose from (customer page)
  shipmentId?: string              // fixed invoice (shipment page)
  defaultAmount?: number
  onClose: () => void
  onSaved: () => void
}

export default function PaymentModal({ customerId, invoices = [], shipmentId, defaultAmount = 0, onClose, onSaved }: Props) {
  const open = invoices.filter((i) => Number(i.balance) > 0)
  const [target, setTarget] = useState<string>(shipmentId ?? open[0]?.shipment_id ?? '')
  const [amount, setAmount] = useState<number>(defaultAmount || Number(open[0]?.balance ?? 0))
  const [method, setMethod] = useState<string>('UPI')
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10))
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    if (!(amount > 0)) return setError('Enter an amount greater than zero.')
    setBusy(true); setError('')
    const { error } = await supabase.from('payments').insert({
      shipment_id: target || null,
      customer_id: target ? null : customerId,
      amount, method, paid_on: paidOn, reference: reference || null, notes: notes || null,
    })
    setBusy(false)
    if (error) return setError(error.message)
    onSaved()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
      <div className="card w-full max-w-md space-y-3 p-6" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-semibold">Record payment</h3>
        {!shipmentId && (
          <label className="block"><span className="label">Apply to</span>
            <select className="input" value={target} onChange={(e) => {
              setTarget(e.target.value)
              const inv = open.find((i) => i.shipment_id === e.target.value)
              if (inv) setAmount(Number(inv.balance))
            }}>
              {open.map((i) => <option key={i.shipment_id} value={i.shipment_id}>{i.invoice_number} · AWB {i.awb_number} · balance {inr(i.balance)}</option>)}
              {customerId && <option value="">On account (not tied to one invoice)</option>}
            </select>
          </label>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className="label">Amount (₹)</span>
            <input className="input" type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></label>
          <label className="block"><span className="label">Date</span>
            <input className="input" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></label>
          <label className="block"><span className="label">Method</span>
            <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
          <label className="block"><span className="label">Reference / UTR / Cheque no.</span>
            <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></label>
        </div>
        <label className="block"><span className="label">Notes</span>
          <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save payment'}</button>
        </div>
      </div>
    </div>
  )
}