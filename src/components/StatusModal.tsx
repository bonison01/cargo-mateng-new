// /home/claude/cargoflow/src/components/StatusModal.tsx
import { useEffect, useState } from 'react'
import { BadgeIndianRupee, CircleCheck } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { inr } from '../lib/charges'
import { PAYMENT_METHODS, STATUSES, type ShipmentStatus } from '../lib/types'

interface Props {
  shipmentId: string
  awb: string
  current: ShipmentStatus
  /** Statuses this booking may move to (see shipmentRules.statusGate). Defaults to all. */
  allowed?: readonly string[]
  /** Shown above the form, e.g. why the list is limited. */
  note?: string
  onClose: () => void
  onSaved: () => void
}
interface Due { total: number; paid: number; balance: number; payMode: string; finalized: boolean; cod: number; party: string }

export default function StatusModal({ shipmentId, awb, current, allowed = STATUSES, note, onClose, onSaved }: Props) {
  const options = STATUSES.filter((x) => allowed.includes(x))
  const nextIdx = Math.min(STATUSES.indexOf(current) + 1, 4)
  const preferred = current === 'Delivered' ? current : STATUSES[nextIdx]
  const [status, setStatus] = useState<ShipmentStatus>(options.includes(preferred) ? preferred : (options.find((x) => x !== current) ?? current))
  const [location, setLocation] = useState('')
  const [remarks, setRemarks] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // boxes on the booking, and how many the customer received
  const [pieces, setPieces] = useState<number | null>(null)
  const [received, setReceived] = useState('')
  const [loadError, setLoadError] = useState('')
  // payment step after "Delivered"
  const [due, setDue] = useState<Due | null>(null)
  const [amount, setAmount] = useState(0)
  const [method, setMethod] = useState('Cash')
  const [reference, setReference] = useState('')
  const [done, setDone] = useState('')

  useEffect(() => {
    supabase.from('shipments').select('pieces').eq('id', shipmentId).single().then(({ data, error }) => {
      if (error || !data) return setLoadError('Could not load the box count. Close this and try again.')
      const n = Number(data.pieces) || 1
      setPieces(n); setReceived(String(n))
    })
  }, [shipmentId])

  const delivering = status === 'Delivered'
  const showBoxes = delivering && pieces !== null && pieces > 1
  const count = Number(received)
  const countValid = Number.isInteger(count) && count >= 1 && count <= (pieces ?? 0)
  const short = showBoxes && countValid && count < pieces!
  const blocked =
    (delivering && pieces === null) || // wait for the box count
    (showBoxes && !countValid) ||
    (short && !remarks.trim())

  async function save() {
    setSaving(true); setError('')
    const { error } = await supabase.from('shipment_events').insert({
      shipment_id: shipmentId, status, location: location || null, remarks: remarks.trim() || null,
      ...(delivering && pieces !== null ? { received_pieces: showBoxes ? count : pieces } : {}),
    })
    if (error) { setSaving(false); return setError(error.message) }
    if (status === 'Delivered') {
      const [{ data: s }, { data: p }] = await Promise.all([
        supabase.from('shipments').select('total_amount, payment_mode, invoice_finalized, cod_amount, billing_name, billing_company, receiver_name').eq('id', shipmentId).single(),
        supabase.from('payments').select('amount').eq('shipment_id', shipmentId),
      ])
      const sh = s as { total_amount: number; payment_mode: string; invoice_finalized: boolean; cod_amount: number; billing_name: string | null; billing_company: string | null; receiver_name: string } | null
      const paid = ((p as { amount: number }[]) ?? []).reduce((a, x) => a + Number(x.amount), 0)
      const balance = Math.max(0, Number(sh?.total_amount ?? 0) - paid)
      if (sh && (balance > 0 || Number(sh.cod_amount) > 0)) {
        setDue({ total: Number(sh.total_amount), paid, balance, payMode: sh.payment_mode, finalized: sh.invoice_finalized,
          cod: Number(sh.cod_amount), party: sh.billing_company || sh.billing_name || sh.receiver_name })
        setAmount(balance)
        setSaving(false)
        return
      }
    }
    setSaving(false)
    onSaved()
  }

  async function collect() {
    if (!(amount > 0)) return setError('Enter the amount received')
    setSaving(true); setError('')
    const { error } = await supabase.from('payments').insert({
      shipment_id: shipmentId, amount: Math.min(amount, due!.balance), method, reference: reference || null, notes: 'Collected on delivery',
    })
    setSaving(false)
    if (error) return setError(error.message)
    setDone(`${inr(Math.min(amount, due!.balance))} recorded. It's in the cash flow too.`)
  }

  if (due) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
        <div className="card w-full max-w-md overflow-hidden">
          <div className="bg-emerald-50 px-6 py-4">
            <div className="flex items-center gap-2 font-semibold text-emerald-800"><CircleCheck size={20} /> {awb} marked Delivered</div>
            {showBoxes && <p className="mt-1 text-sm text-emerald-800">{count} of {pieces} boxes received</p>}
          </div>
          <div className="space-y-4 p-6">
            {done ? (
              <p className="flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"><CircleCheck size={18} /> {done}</p>
            ) : (
              <>
                {due.balance > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                    <div className="flex items-center gap-2 text-sm font-medium text-amber-900"><BadgeIndianRupee size={18} /> Payment pending on this booking</div>
                    <div className="mt-2 flex items-end justify-between">
                      <div className="text-xs text-amber-900/80">
                        {due.party} · {due.payMode}<br />
                        Total {inr(due.total)}{!due.finalized && ' (estimate)'} · received {inr(due.paid)}
                      </div>
                      <div className="text-2xl font-bold text-amber-900">{inr(due.balance)}</div>
                    </div>
                  </div>
                )}
                {due.cod > 0 && (
                  <p className="rounded-lg bg-violet-50 p-3 text-sm text-violet-800">
                    COD: collect <b>{inr(due.cod)}</b> for the sender (goods value). This is separate from freight.
                  </p>
                )}
                {due.balance > 0 && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block"><span className="label">Amount received now (₹)</span>
                        <input className="input text-lg font-semibold" type="number" min={0} max={due.balance} value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></label>
                      <label className="block"><span className="label">Method</span>
                        <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
                    </div>
                    <label className="block"><span className="label">Reference / UTR (optional)</span>
                      <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></label>
                  </>
                )}
              </>
            )}
            {error && <p className="text-sm text-red-600">{error}</p>}
          </div>
          <div className="flex justify-end gap-2 border-t bg-slate-50 px-6 py-3">
            {done || due.balance <= 0
              ? <button className="btn-primary" onClick={onSaved}>Done</button>
              : <>
                  <button className="btn-ghost" onClick={onSaved}>Not now (keep as due)</button>
                  <button className="btn-primary" disabled={saving} onClick={collect}>{saving ? 'Saving…' : 'Record payment'}</button>
                </>}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
      <div className="card w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-semibold">Update status</h3>
        <p className="mb-4 text-sm text-slate-500">AWB {awb} · currently <b>{current}</b></p>
        {note && <p className="mb-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{note}</p>}
        <div className="space-y-3">
          <label className="block">
            <span className="label">New status</span>
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value as ShipmentStatus)}>
              {options.map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
          {showBoxes && (
            <label className="block">
              <span className="label">Boxes received by customer (of {pieces})</span>
              <input className="input" type="number" inputMode="numeric" min={1} max={pieces!} step={1}
                value={received} onChange={(e) => setReceived(e.target.value)} />
              {!countValid && <span className="mt-1 block text-xs text-red-600">Enter a number from 1 to {pieces}.</span>}
              {short && <span className="mt-1 block text-xs text-amber-700">{pieces! - count} box(es) short. Add a remark to explain.</span>}
            </label>
          )}
          <label className="block">
            <span className="label">Location / Hub</span>
            <input className="input" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Imphal Hub" />
          </label>
          <label className="block">
            <span className="label">Remarks{short ? ' (required)' : ''}</span>
            <textarea className="input" rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)}
              placeholder={delivering ? 'Received by…' : ''} />
          </label>
          {delivering && <p className="text-xs text-slate-500">If money is still due on this booking, you'll be asked to record the payment next.</p>}
          {delivering && loadError && <p className="text-sm text-red-600">{loadError}</p>}
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={saving || status === current || blocked} onClick={save}>
            {saving ? 'Saving…' : 'Update'}
          </button>
        </div>
      </div>
    </div>
  )
}