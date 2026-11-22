// /home/claude/cargoflow/src/pages/QuickBooking.tsx
import { Ic } from '../components/icons'
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { chargeableWeight, computeCharges, fmtDate, inr } from '../lib/charges'
import { quote, useRates } from '../lib/rates'
import { isPin, lookupPincode } from '../lib/pincode'
import { uploadPhotos } from '../lib/photos'
import { CHARGE_KEYS, INDIAN_STATES, PRODUCT_TYPES, type ChargeFields, type CompanySettings, type CustomerBalance, type Shipment } from '../lib/types'
import { Barcode, StatusBadge } from '../components/ui'
import CustomerPicker from '../components/CustomerPicker'
import CustomerFormModal from '../components/CustomerFormModal'

interface Party { name: string; company: string; phone: string; address: string; city: string; state: string; pincode: string; gstin: string }
const empty: Party = { name: '', company: '', phone: '', address: '', city: '', state: '', pincode: '', gstin: '' }
const fromCustomer = (c: CustomerBalance): Party => ({
  name: c.name, company: c.company ?? '', phone: c.phone, address: c.address ?? '', city: c.city ?? '',
  state: c.state ?? '', pincode: c.pincode ?? '', gstin: c.gstin ?? '',
})

function PartyInputs({ v, set }: { v: Party; set: React.Dispatch<React.SetStateAction<Party>> }) {
  async function pin(p: string) {
    set((x) => ({ ...x, pincode: p }))
    if (!isPin(p)) return
    const info = await lookupPincode(p)
    if (info) set((x) => (x.pincode === p ? { ...x, state: info.state, city: info.city || x.city } : x))
  }
  const f = (k: keyof Party) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => set((x) => ({ ...x, [k]: e.target.value }))
  return (
    <div className="grid grid-cols-2 gap-3">
      <input className="input" placeholder="Name *" required value={v.name} onChange={f('name')} />
      <input className="input" placeholder="Phone *" required pattern="[0-9+\- ]{7,15}" value={v.phone} onChange={f('phone')} />
      <input className="input" placeholder="PIN code *" required pattern="[1-9][0-9]{5}" maxLength={6} inputMode="numeric" value={v.pincode} onChange={(e) => pin(e.target.value.replace(/\D/g, ''))} />
      <input className="input" placeholder="City *" required value={v.city} onChange={f('city')} />
      <textarea className="input col-span-2" rows={2} placeholder="Address *" required value={v.address} onChange={f('address')} />
      <select className="input" required value={v.state} onChange={f('state')}>
        <option value="">State (auto from PIN)</option>{INDIAN_STATES.map((s) => <option key={s}>{s}</option>)}
      </select>
      <input className="input" placeholder="Company (optional)" value={v.company} onChange={f('company')} />
    </div>
  )
}

export default function QuickBooking() {
  const { currentLocation } = useAuth()
  const [settings, setSettings] = useState<CompanySettings | null>(null)
  const [receiver, setReceiver] = useState<Party>(empty)
  const [receiverCust, setReceiverCust] = useState<{ id: string; label: string } | null>(null)
  const [productType, setProductType] = useState<string>('Parcel / Box')
  const [weight, setWeight] = useState<string>('')
  const [boxes, setBoxes] = useState<number>(1)
  const [pickup, setPickup] = useState(false)
  const [delivery, setDelivery] = useState(true)
  const [billOther, setBillOther] = useState(false)
  const [billing, setBilling] = useState<Party>(empty)
  const [billingCust, setBillingCust] = useState<{ id: string; label: string } | null>(null)
  const [files, setFiles] = useState<{ file: File; url: string }[]>([])
  const [adding, setAdding] = useState<null | 'receiver' | 'billing'>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<{ id: string; awb: string } | null>(null)
  const [recent, setRecent] = useState<Shipment[]>([])
  const rates = useRates()

  const loadRecent = () => supabase.from('shipments').select('*').eq('is_quick', true).eq('needs_review', true)
    .order('created_at', { ascending: false }).limit(10).then(({ data }) => setRecent((data as Shipment[]) ?? []))

  useEffect(() => {
    supabase.from('company_settings').select('*').eq('id', 1).single().then(({ data }) => setSettings(data as CompanySettings))
    loadRecent()
  }, [])

  const originPin = currentLocation?.pincode || settings?.default_origin_pincode || ''
  const origin = currentLocation
    ? `${currentLocation.name} · ${currentLocation.city ?? ''} ${currentLocation.pincode}`
    : originPin ? `Default origin ${originPin}` : ''

  // Estimated value from the zone rate card (final value is confirmed after weighing).
  const estimate = (() => {
    const w = Number(weight)
    if (!rates || !settings || !(w > 0) || !receiver.pincode || !originPin) return null
    const n = Math.max(1, Math.floor(boxes || 1))
    const q = quote(rates, {
      originPin, originState: currentLocation?.state ?? '', destPin: receiver.pincode, destState: receiver.state,
      mode: 'Surface', service: 'Standard', weight: chargeableWeight(w, 0), boxes: n, pickup, delivery,
      cod: false, codAmount: 0, fragile: false, declared: 0,
      defaults: { docket: Number(settings.default_docket_charge ?? 0), fuel: Number(settings.default_fuel_pct ?? 0) },
    })
    const bill = billOther ? billing : receiver
    const base = Object.fromEntries(CHARGE_KEYS.map((k) => [k, 0])) as unknown as ChargeFields
    const c = computeCharges({ ...base, gst_pct: Number(settings.default_gst_pct ?? 18), ...q.charges }, q.billWeight,
      !!bill.state && bill.state === (settings.state || currentLocation?.state), q.minFreight)
    return { q, c }
  })()

  function reset() {
    setReceiver(empty); setReceiverCust(null); setProductType('Parcel / Box'); setWeight(''); setBoxes(1)
    setPickup(false); setDelivery(true); setBillOther(false); setBilling(empty); setBillingCust(null); setFiles([]); setDone(null); setError('')
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!originPin) return setError('No origin PIN: ask an admin to assign you a location (Users & Access) or set the business default PIN in Settings.')
    const w = Number(weight)
    if (!(w > 0)) return setError('Enter the estimated weight.')
    const n = Math.max(1, Math.floor(boxes || 1))
    setBusy(true); setError('')
    try {
      let senderState = currentLocation?.state ?? ''
      let senderCity = currentLocation?.city ?? ''
      if (!senderState) {
        const info = await lookupPincode(originPin)
        senderState = info?.state ?? ''; senderCity = senderCity || info?.city || ''
      }
      const bill = billOther ? billing : receiver
      const billedId = billOther ? billingCust?.id ?? null : receiverCust?.id ?? null
      const branchName = currentLocation?.name ?? settings?.company_name ?? 'Branch'
      const row = {
        location_id: currentLocation?.id ?? null,
        is_quick: true, needs_review: true,
        // Sender = the user's branch until the booking is completed.
        sender_name: branchName, sender_company: settings?.company_name ?? null,
        sender_phone: currentLocation?.phone || settings?.phone || '-',
        sender_address: currentLocation?.address || settings?.address || branchName,
        sender_city: senderCity || '-', sender_state: senderState || '-', sender_pincode: originPin,
        receiver_name: receiver.name, receiver_company: receiver.company || null, receiver_phone: receiver.phone,
        receiver_address: receiver.address, receiver_city: receiver.city, receiver_state: receiver.state, receiver_pincode: receiver.pincode,
        receiver_gstin: receiver.gstin || null, receiver_customer_id: receiverCust?.id ?? null,
        bill_to: billOther ? 'other' : 'receiver', billed_customer_id: billedId,
        billing_name: bill.name, billing_company: bill.company || null, billing_phone: bill.phone, billing_address: bill.address,
        billing_city: bill.city, billing_state: bill.state, billing_pincode: bill.pincode, billing_gstin: bill.gstin || null,
        shipping_same_as_receiver: true,
        shipping_name: receiver.name, shipping_phone: receiver.phone, shipping_address: receiver.address,
        shipping_city: receiver.city, shipping_state: receiver.state, shipping_pincode: receiver.pincode,
        product_description: productType, product_category: productType,
        content_type: productType === 'Documents' ? 'Document' : 'Non-Document',
        pickup_required: pickup, delivery_required: delivery,
        payment_mode: billedId ? 'Credit' : 'To Pay',
        pieces: n, actual_weight: w, chargeable_weight: estimate?.q.billWeight ?? chargeableWeight(w, 0),
        gst_pct: settings?.default_gst_pct ?? 18, fuel_surcharge_pct: settings?.default_fuel_pct ?? 0,
        ...(estimate ? Object.fromEntries(CHARGE_KEYS.map((k) => [k, estimate.c[k]])) : {}),
        notes: 'Quick booking — estimated weight, complete details after weighing',
      }
      const { data, error } = await supabase.from('shipments').insert(row).select('id, awb_number').single()
      if (error) throw error
      const each = Math.round((w / n) * 1000) / 1000
      const { error: pe } = await supabase.from('parcels').insert(
        Array.from({ length: n }, (_, i) => ({ shipment_id: data.id, piece_no: i + 1, description: productType, actual_weight: i === n - 1 ? Math.round((w - each * (n - 1)) * 1000) / 1000 : each })))
      if (pe) { await supabase.from('shipments').delete().eq('id', data.id); throw pe }
      if (files.length) {
        const paths = await uploadPhotos(data.id as string, files.map((f) => f.file))
        await supabase.from('shipments').update({ photos: paths }).eq('id', data.id)
      }
      setDone({ id: data.id as string, awb: data.awb_number as string })
      loadRecent()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <div className="mx-auto max-w-lg space-y-4">
        <div className="card space-y-4 p-8 text-center">
          <div className="text-sm text-emerald-700">✓ Booked</div>
          <div className="text-xs uppercase tracking-wide text-slate-500">Consignment / AWB number</div>
          <div className="font-mono text-3xl font-bold">{done.awb}</div>
          <div className="flex justify-center"><Barcode value={done.awb} height={50} /></div>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <a className="btn-ghost" href={`/shipments/${done.id}/receipt`} target="_blank" rel="noreferrer"><Ic.Receipt /> Receipt</a>
            <a className="btn-ghost" href={`/shipments/${done.id}/label`} target="_blank" rel="noreferrer"><Ic.Label /> Labels</a>
            <Link className="btn-ghost" to={`/shipments/${done.id}/edit`}>Complete details</Link>
            <button className="btn-primary" onClick={reset}><Ic.Plus /> Next booking</button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold"><Ic.Quick /> Quick booking</h1>
          <p className="text-sm text-slate-500">From <b>{origin || '—'}</b>. Add weights, sender and charges later from the shipments list.</p>
        </div>
        <Link to="/shipments?review=1" className="text-sm text-brand-600">Pending details ({recent.length}) →</Link>
      </div>
      {!currentLocation && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">You have no location assigned, so the business default PIN from Settings is used as origin.</p>}

      <form onSubmit={submit} className="card divide-y divide-slate-100">
        <section className="space-y-3 p-5">
          <h2 className="text-sm font-semibold">Receiver</h2>
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <CustomerPicker selectedId={receiverCust?.id ?? null} selectedLabel={receiverCust?.label}
                onPick={(c) => { setReceiverCust({ id: c.id, label: c.company || c.name }); setReceiver(fromCustomer(c)) }} onClear={() => setReceiverCust(null)} />
            </div>
            {!receiverCust && <button type="button" className="btn-ghost btn-sm" onClick={() => setAdding('receiver')}><Ic.Plus /> New customer</button>}
          </div>
          <PartyInputs v={receiver} set={setReceiver} />
        </section>

        <section className="grid gap-4 p-5 sm:grid-cols-2">
          <label className="block"><span className="label">Product type</span>
            <select className="input" value={productType} onChange={(e) => setProductType(e.target.value)}>{PRODUCT_TYPES.map((p) => <option key={p}>{p}</option>)}</select></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="label">No. of boxes *</span>
              <div className="flex">
                <button type="button" className="btn-ghost rounded-r-none px-3" onClick={() => setBoxes(Math.max(1, boxes - 1))}>−</button>
                <input className="input rounded-none text-center" type="number" min={1} max={999} required value={boxes} onChange={(e) => setBoxes(Number(e.target.value))} />
                <button type="button" className="btn-ghost rounded-l-none px-3" onClick={() => setBoxes(boxes + 1)}><Ic.Plus /> </button>
              </div></label>
            <label className="block"><span className="label">Est. total weight (kg) *</span>
              <input className="input" type="number" min={0.01} step="0.01" required value={weight} onChange={(e) => setWeight(e.target.value)} /></label>
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <label className={`flex flex-1 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${pickup ? 'border-brand-500 bg-brand-50' : 'border-slate-200'}`}>
              <input type="checkbox" checked={pickup} onChange={(e) => setPickup(e.target.checked)} /> <Ic.Truck /> Pickup required</label>
            <label className={`flex flex-1 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${delivery ? 'border-brand-500 bg-brand-50' : 'border-slate-200'}`}>
              <input type="checkbox" checked={delivery} onChange={(e) => setDelivery(e.target.checked)} /> <Ic.Home /> Delivery required</label>
          </div>
          <div className="sm:col-span-2">
            <span className="label">Product photo (optional)</span>
            <div className="flex flex-wrap gap-2">
              {files.map((f, i) => (
                <div key={f.url} className="relative h-16 w-16 overflow-hidden rounded-lg border">
                  <img src={f.url} className="h-full w-full object-cover" />
                  <button type="button" className="absolute right-0.5 top-0.5 rounded bg-black/60 px-1 text-xs text-white" onClick={() => setFiles(files.filter((_, j) => j !== i))}>✕</button>
                </div>
              ))}
              {files.length < 3 && (
                <label className="grid h-16 w-16 cursor-pointer place-items-center rounded-lg border-2 border-dashed border-slate-300 text-xs text-slate-500">
                  <Ic.Camera />                   <input type="file" accept="image/*" capture="environment" multiple className="hidden"
                    onChange={(e) => { const add = Array.from(e.target.files ?? []).slice(0, 3 - files.length); setFiles([...files, ...add.map((file) => ({ file, url: URL.createObjectURL(file) }))]); e.target.value = '' }} />
                </label>
              )}
            </div>
          </div>
        </section>

        <section className="space-y-3 p-5">
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={billOther} onChange={(e) => setBillOther(e.target.checked)} /> Billing address (optional)
            <span className="font-normal text-slate-500">{billOther ? '' : '— bills the receiver by default'}</span>
          </label>
          {billOther && (
            <>
              <div className="flex items-center gap-3">
                <div className="flex-1">
                  <CustomerPicker selectedId={billingCust?.id ?? null} selectedLabel={billingCust?.label}
                    onPick={(c) => { setBillingCust({ id: c.id, label: c.company || c.name }); setBilling(fromCustomer(c)) }} onClear={() => setBillingCust(null)} />
                </div>
                {!billingCust && <button type="button" className="btn-ghost btn-sm" onClick={() => setAdding('billing')}><Ic.Plus /> New customer</button>}
              </div>
              <PartyInputs v={billing} set={setBilling} />
              <input className="input" placeholder="GSTIN (optional)" maxLength={15} value={billing.gstin} onChange={(e) => setBilling({ ...billing, gstin: e.target.value.toUpperCase() })} />
            </>
          )}
        </section>

        <div className="flex items-center justify-between gap-3 p-5">
          {error ? <p className="text-sm text-red-600">{error}</p> : (
            <div className="text-sm">
              {estimate?.q.card
                ? <>Estimated value <b>{inr(estimate.c.total_amount)}</b> <span className="text-xs text-slate-500">({estimate.q.origin?.name ?? '?'} → {estimate.q.dest?.name ?? '?'}{estimate.q.destOda ? ', extra-mile' : ''})</span></>
                : <span className="text-xs text-slate-400">One AWB for the booking, plus one per box. {rates && receiver.pincode && Number(weight) > 0 ? 'No rate card for this route — value will be set at weighing.' : ''}</span>}
            </div>)}
          <div className="flex gap-2">
            <button type="button" className="btn-ghost" onClick={reset}>Clear</button>
            <button className="btn-primary" disabled={busy}>{busy ? 'Booking…' : 'Book & get AWB'}</button>
          </div>
        </div>
      </form>

      {recent.length > 0 && (
        <div className="card overflow-hidden">
          <div className="p-4 text-sm font-semibold">Quick bookings waiting for details</div>
          <table className="w-full">
            <tbody className="divide-y divide-slate-100">
              {recent.map((s) => (
                <tr key={s.id}>
                  <td className="td font-mono"><Link className="text-brand-600" to={`/shipments/${s.id}`}>{s.awb_number}</Link></td>
                  <td className="td">{s.receiver_name} · {s.receiver_city}</td>
                  <td className="td">{s.pieces} box · {s.actual_weight} kg est.</td>
                  <td className="td">{fmtDate(s.booking_date)}</td>
                  <td className="td"><StatusBadge status={s.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {adding && (
        <CustomerFormModal
          initial={{ ...(adding === 'receiver' ? receiver : billing), customer_type: (adding === 'receiver' ? receiver : billing).gstin ? 'B2B' : 'B2C' }}
          onClose={() => setAdding(null)}
          onSaved={async (cid, label) => {
            const { data } = await supabase.from('customer_balances').select('*').eq('id', cid).single()
            const p = data ? fromCustomer(data as CustomerBalance) : null
            if (adding === 'receiver') { setReceiverCust({ id: cid, label }); if (p) setReceiver(p) }
            else { setBillingCust({ id: cid, label }); if (p) setBilling(p) }
            setAdding(null)
          }} />
      )}
    </div>
  )
}