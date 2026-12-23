// /home/claude/cargoflow/src/components/StatusModal.tsx
import { useEffect, useState } from 'react'
import { BadgeIndianRupee, CircleCheck } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { inr } from '../lib/charges'
import { PAYMENT_METHODS, STATUSES, type ShipmentStatus } from '../lib/types'
import { BAG_RELEASED } from '../lib/shipmentRules'

/** A box and the bag it is in (boxes of one booking can be in different bags). */
type BoxRow = { piece_no: number; bag_id: string | null; delivered_at: string | null; bags: { bag_code: string; status: string } | null }
const arrived = (b: BoxRow) => !!b.bags && (BAG_RELEASED.includes(b.bags.status) || b.bags.status === 'Closed')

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
  // Boxes split over bags: only boxes whose bag has arrived can be delivered.
  const [boxes, setBoxes] = useState<BoxRow[]>([])
  const [pickedBoxes, setPickedBoxes] = useState<number[]>([])
  const [delivered, setDelivered] = useState(0) // boxes already delivered (last "Delivered" update)
  const [autoRemark, setAutoRemark] = useState('')
  // payment step after "Delivered"
  const [due, setDue] = useState<Due | null>(null)
  const [amount, setAmount] = useState(0)
  const [method, setMethod] = useState('Cash')
  const [reference, setReference] = useState('')
  const [done, setDone] = useState('')

  useEffect(() => {
    Promise.all([
      supabase.from('shipments').select('pieces').eq('id', shipmentId).single(),
      supabase.from('parcels').select('piece_no, bag_id, delivered_at, bags(bag_code, status)').eq('shipment_id', shipmentId).order('piece_no'),
      supabase.from('shipment_events').select('received_pieces, created_at').eq('shipment_id', shipmentId).eq('status', 'Delivered')
        .not('received_pieces', 'is', null).order('created_at', { ascending: false }).limit(1),
    ]).then(([a, b, c]) => {
      if (a.error || !a.data) return setLoadError('Could not load the box count. Close this and try again.')
      const n = Number(a.data.pieces) || 1
      const bx = (b.data as unknown as BoxRow[]) ?? []
      const doneBoxes = bx.filter((x) => x.delivered_at).length
      const done = Math.max(doneBoxes, Number((c.data as { received_pieces: number }[] | null)?.[0]?.received_pieces ?? 0))
      const anyArrived = bx.some(arrived)
      // boxes that can be delivered now: not delivered yet, and (if any bag has arrived) in an arrived bag
      const ready = bx.filter((x) => !x.delivered_at && (!anyArrived || arrived(x)))
      setPieces(n); setBoxes(bx); setDelivered(done)
      setPickedBoxes(ready.map((x) => x.piece_no))
      setReceived(String(anyArrived ? done + ready.length : n))
      const waiting = bx.filter((x) => !x.delivered_at && anyArrived && !arrived(x))
      if (waiting.length && ready.length) {
        setAutoRemark(`Box ${ready.map((x) => x.piece_no).join(', ')} delivered. Box ${waiting.map((x) => x.piece_no).join(', ')} still in transit (${[...new Set(waiting.map((x) => x.bags?.bag_code ?? 'not in a bag'))].join(', ')}).`)
      }
    })
  }, [shipmentId])
  // Some boxes arrived, others still on the way in other bags → pick from the arrived boxes only.
  // …or some boxes are already delivered → show every box, delivered ones greyed out.
  const splitArrival = boxes.length > 1 && ((boxes.some(arrived) && boxes.some((x) => !arrived(x))) || boxes.some((x) => x.delivered_at))
  const canPick = (b: BoxRow) => !b.delivered_at && (!boxes.some(arrived) || arrived(b))

  const delivering = status === 'Delivered'
  // Delivering only the arrived boxes: fill in the remark saying which boxes are still on the way.
  useEffect(() => { if (delivering && autoRemark) setRemarks((r) => r || autoRemark) }, [delivering, autoRemark])
  const showBoxes = delivering && pieces !== null && pieces > 1
  // count = boxes the customer has received in total (already delivered + picked now)
  const doneNow = boxes.filter((x) => x.delivered_at).length
  const count = splitArrival ? doneNow + pickedBoxes.length : Number(received)
  const countValid = splitArrival ? pickedBoxes.length >= 1 : Number.isInteger(count) && count >= 1 && count <= (pieces ?? 0)
  // Already "Delivered" with boxes left: allow delivering the rest (another Delivered update with the new total).
  const moreToDeliver = current === 'Delivered' && delivering && pieces !== null && delivered > 0 && delivered < pieces && count > delivered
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
      ...(delivering && splitArrival ? { delivered_boxes: pickedBoxes } : {}),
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
          {showBoxes && splitArrival && (
            <div>
              <span className="label">Boxes received by customer (of {pieces})</span>
              <div className="flex flex-wrap gap-2">
                {boxes.map((b) => {
                  const ok = canPick(b)
                  const on = ok && pickedBoxes.includes(b.piece_no)
                  return (
                    <button key={b.piece_no} type="button" disabled={!ok}
                      onClick={() => setPickedBoxes(on ? pickedBoxes.filter((x) => x !== b.piece_no) : [...pickedBoxes, b.piece_no].sort((x, y) => x - y))}
                      title={b.delivered_at ? 'Already delivered' : ok ? (b.bags ? `In ${b.bags.bag_code} (${b.bags.status})` : 'Ready') : `Not arrived yet: ${b.bags ? `${b.bags.bag_code} (${b.bags.status})` : 'not in a bag'}`}
                      className={`flex min-w-[5.5rem] flex-col items-start rounded-lg border px-3 py-2 text-left text-xs transition
                        ${!ok ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400' : on ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-emerald-500'}`}>
                      <span className={`font-semibold ${b.delivered_at ? 'line-through' : ''}`}>Box {b.piece_no} {on && '✓'}</span>
                      <span className="text-[10px]">{b.delivered_at ? 'delivered' : ok ? (arrived(b) ? 'arrived' : 'ready') : b.bags ? `${b.bags.status}` : 'not bagged'}</span>
                    </button>
                  )
                })}
              </div>
              <span className="mt-1 block text-xs text-slate-500">Delivered boxes and boxes whose bag hasn't arrived are greyed out.{doneNow > 0 && ` ${doneNow} already delivered.`}</span>
              {!countValid && <span className="mt-1 block text-xs text-red-600">{boxes.some(canPick) ? 'Pick at least one box.' : 'No box is ready to deliver yet.'}</span>}
            </div>
          )}
          {showBoxes && !splitArrival && (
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
          <button className="btn-primary" disabled={saving || (status === current && !moreToDeliver) || blocked} onClick={save}>
            {saving ? 'Saving…' : delivering && splitArrival ? `Deliver ${pickedBoxes.length} box${pickedBoxes.length === 1 ? '' : 'es'}${count < (pieces ?? 0) ? ` (${count} of ${pieces} received)` : ''}` : delivering && showBoxes && count < (pieces ?? 0) ? `Deliver ${count} of ${pieces} boxes` : 'Update'}
          </button>
        </div>
      </div>
    </div>
  )
}