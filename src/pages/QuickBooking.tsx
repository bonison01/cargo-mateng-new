// /home/claude/cargoflow/src/pages/QuickBooking.tsx
import { Ic } from '../components/icons'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Copy, IndianRupee, RotateCcw, Truck, User, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { chargeableWeight, computeCharges, inr } from '../lib/charges'
import { explainNoMatch, quote, useRates } from '../lib/rates'
import { isPin, lookupPincode } from '../lib/pincode'
import { uploadPhotos } from '../lib/photos'
import {
  CHARGE_KEYS, INDIAN_STATES, MODES, PAYMENT_METHODS, PAYMENT_MODES, PRODUCT_TYPES, SERVICES,
  type ChargeFields, type CompanySettings, type CustomerBalance,
} from '../lib/types'
import { Barcode } from '../components/ui'
import { Drawer, Toggle } from '../components/settings-ui'
import CustomerPicker from '../components/CustomerPicker'
import CustomerFormModal from '../components/CustomerFormModal'
import { cleanPhone, onPhone, phoneAttrs } from '../lib/phone'
import { CARRIER_LIST, carrierTrackUrl, useNetwork } from '../lib/network'

interface Party { name: string; company: string; phone: string; address: string; city: string; state: string; pincode: string; gstin: string }
type Link_ = { id: string; label: string } | null
type Editable = 'rate_per_kg' | 'fuel_surcharge_pct' | 'docket_charge' | 'pickup_charge' | 'handling_charge' | 'packaging_charge' | 'extra_mile_charge' | 'cod_charge' | 'insurance_charge' | 'other_charges' | 'gst_pct'

const empty: Party = { name: '', company: '', phone: '', address: '', city: '', state: '', pincode: '', gstin: '' }
const fromCustomer = (c: CustomerBalance): Party => ({
  name: c.name, company: c.company ?? '', phone: cleanPhone(c.phone), address: c.address ?? '', city: c.city ?? '',
  state: c.state ?? '', pincode: c.pincode ?? '', gstin: c.gstin ?? '',
})
const partyOk = (p: Party) => !!(p.name && p.phone && isPin(p.pincode) && p.city && p.state && p.address)

/** Compact party fields: 3 short rows. */
function PartyFields({ v, set, required = true, pinAttr }: { v: Party; set: React.Dispatch<React.SetStateAction<Party>>; required?: boolean; pinAttr?: Record<string, string> }) {
  async function pin(p: string) {
    set((x) => ({ ...x, pincode: p }))
    if (!isPin(p)) return
    const info = await lookupPincode(p)
    if (info) set((x) => (x.pincode === p ? { ...x, state: info.state, city: info.city || x.city } : x))
  }
  const f = (k: keyof Party) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => set((x) => ({ ...x, [k]: e.target.value }))
  const r = required ? ' *' : ''
  return (
    <div className="grid grid-cols-6 gap-2">
      <input className="input col-span-3" placeholder={`Name${r}`} required={required} value={v.name} onChange={f('name')} />
      <input className="input col-span-3" placeholder={`Phone${r}`} required={required} {...phoneAttrs} value={cleanPhone(v.phone)} onChange={onPhone(f('phone'))} />
      <input className="input col-span-2 font-mono" placeholder={`PIN${r}`} required={required} pattern="[1-9][0-9]{5}" maxLength={6} inputMode="numeric" value={v.pincode} onChange={(e) => pin(e.target.value.replace(/\D/g, ''))} {...pinAttr} />
      <input className="input col-span-2" placeholder={`City${r}`} required={required} value={v.city} onChange={f('city')} />
      <select className="input col-span-2" required={required} value={v.state} onChange={f('state')}>
        <option value="">State{r}</option>{INDIAN_STATES.map((s) => <option key={s}>{s}</option>)}
      </select>
      <input className="input col-span-6" placeholder={`Address${r}`} required={required} value={v.address} onChange={f('address')} />
    </div>
  )
}

/** A small "optional extra" button with a one-line summary; opens a side panel. */
function Extra({ icon, label, summary, onClick, active }: { icon: ReactNode; label: string; summary: string; onClick: () => void; active?: boolean }) {
  return (
    <button type="button" onClick={onClick}
      className={`flex w-full min-w-0 flex-1 items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition hover:border-brand-400 ${active ? 'border-brand-300 bg-brand-50/60' : 'border-slate-200 bg-white'}`}>
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${active ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-500'}`}>{icon}</span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{label}</span><span className="block truncate text-xs text-slate-500">{summary}</span></span>
      <ChevronRight size={16} className="shrink-0 text-slate-300" />
    </button>
  )
}

export default function QuickBooking() {
  const { currentLocation, profile } = useAuth()
  const rates = useRates()
  const [settings, setSettings] = useState<CompanySettings | null>(null)
  // Third-party side: booked through another carrier (India Post etc.)
  const { tp } = useNetwork()
  const [carrier, setCarrier] = useState('')
  const [carrierNo, setCarrierNo] = useState('')
  const [carrierCost, setCarrierCost] = useState('')
  const [pending, setPending] = useState(0)

  const [receiver, setReceiver] = useState<Party>(empty)
  const [receiverCust, setReceiverCust] = useState<Link_>(null)
  const [productType, setProductType] = useState<string>('Parcel / Box')
  const [weight, setWeight] = useState<string>('')
  const [boxes, setBoxes] = useState<number>(1)
  const [pickup, setPickup] = useState(false)
  const [delivery, setDelivery] = useState(false)
  const [files, setFiles] = useState<{ file: File; url: string }[]>([])

  const [panel, setPanel] = useState<null | 'sender' | 'mode' | 'charges'>(null)
  const [useBranch, setUseBranch] = useState(true)
  const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)
  const [bookingDate, setBookingDate] = useState(todayIST)
  const [fromPin, setFromPin] = useState('')          // sender PIN when no sender is entered (defaults to the user's location)
  const [fromTouched, setFromTouched] = useState(false)
  const [fromInfo, setFromInfo] = useState<{ city: string; state: string } | null>(null)
  const [sameAsReceiver, setSameAsReceiver] = useState(false)
  const [sender, setSender] = useState<Party>(empty)
  const [senderCust, setSenderCust] = useState<Link_>(null)
  const [mode, setMode] = useState({ transport: 'Air', service: 'Express', payment: '', cod: 0, expected: '' })
  const [manual, setManual] = useState<Partial<Record<Editable, number>> | null>(null)
  const [discount, setDiscount] = useState(0)
  const [finalize, setFinalize] = useState(false)
  const [receivedOverride, setReceived] = useState<number | null>(null)
  const [receivedVia, setReceivedVia] = useState('Cash')

  const [adding, setAdding] = useState<null | 'receiver' | 'sender'>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<{ id: string; awb: string; finalized: boolean; total: number; due: number } | null>(null)

  const loadPending = () => supabase.from('shipments').select('id', { count: 'exact', head: true }).eq('is_quick', true).eq('needs_review', true).eq('is_third_party', tp)
    .then(({ count }) => setPending(count ?? 0))
  useEffect(() => {
    supabase.from('company_settings').select('*').eq('id', 1).single().then(({ data }) => {
      setSettings(data as CompanySettings); setCarrier((c) => c || (data as CompanySettings | null)?.default_carrier || 'India Post')
    })
    loadPending()
  }, [])

  useEffect(() => { if (!fromTouched) setFromPin(currentLocation?.pincode || settings?.default_origin_pincode || '') }, [currentLocation?.pincode, settings?.default_origin_pincode, fromTouched])
  useEffect(() => {
    setFromInfo(null)
    if (isPin(fromPin)) lookupPincode(fromPin).then((i) => setFromInfo(i ? { city: i.city, state: i.state } : null))
  }, [fromPin])

  // ── derived ──
  const customSender = !useBranch                     // full sender entered in the side panel
  const branchPin = currentLocation?.pincode || settings?.default_origin_pincode || ''
  const branchName = currentLocation?.name ?? settings?.company_name ?? 'Branch'
  const originPin = customSender && isPin(sender.pincode) ? sender.pincode : fromPin
  const originState = customSender && sender.state ? sender.state : fromInfo?.state ?? currentLocation?.state ?? ''
  // Who pays: the sender (panel sender / receiver if ticked / branch), except "To Pay" where the receiver pays.
  const senderCustId = customSender ? senderCust?.id ?? null : sameAsReceiver ? receiverCust?.id ?? null : null
  const autoPay = 'To Pay'
  const toPay = (mode.payment || autoPay) === 'To Pay'
  const billedId = toPay ? receiverCust?.id ?? null : senderCustId
  const billState = toPay ? receiver.state : customSender ? sender.state : originState
  const payMode = mode.payment || autoPay
  const w = Number(weight)
  const n = Math.max(1, Math.floor(boxes || 1))

  const priced = (() => {
    if (!settings || !(w > 0)) return null
    const defaults = { docket: Number(settings.default_docket_charge ?? 0), fuel: Number(settings.default_fuel_pct ?? 0) }
    const q = rates && isPin(receiver.pincode) && originPin ? quote(rates, {
      originPin, originState, destPin: receiver.pincode, destState: receiver.state,
      mode: mode.transport, service: mode.service, weight: chargeableWeight(w, 0), boxes: n, pickup, delivery,
      cod: payMode === 'COD', codAmount: Number(mode.cod), fragile: false, declared: 0, defaults,
    }) : null
    const auto: Record<Editable, number> = {
      rate_per_kg: q?.charges.rate_per_kg ?? 0, fuel_surcharge_pct: q?.charges.fuel_surcharge_pct ?? defaults.fuel,
      docket_charge: q?.charges.docket_charge ?? defaults.docket, pickup_charge: q?.charges.pickup_charge ?? 0,
      handling_charge: q?.charges.handling_charge ?? 0, packaging_charge: q?.charges.packaging_charge ?? 0, extra_mile_charge: q?.charges.extra_mile_charge ?? 0,
      cod_charge: q?.charges.cod_charge ?? 0, insurance_charge: q?.charges.insurance_charge ?? 0,
      other_charges: q?.charges.other_charges ?? 0, gst_pct: Number(settings.default_gst_pct ?? 18),
    }
    const used = { ...auto, ...(manual ?? {}) }
    const billW = q && !manual ? q.billWeight : chargeableWeight(w, 0)
    const base = Object.fromEntries(CHARGE_KEYS.map((k) => [k, 0])) as unknown as ChargeFields
    // third party: the carrier's charge is billed on the invoice
    const c = computeCharges({ ...base, ...used, discount, carrier_cost: tp ? Number(carrierCost) || 0 : 0 }, billW, !!billState && billState === (settings.state || currentLocation?.state), manual ? 0 : q?.minFreight ?? 0)
    return { q, c, used, billW }
  })()
  const total = priced?.c.total_amount ?? 0
  // Prepaid = paid at the counter now (nothing due). To Pay / COD / Credit = full amount due.
  const received = Math.min(Math.max(0, receivedOverride ?? (payMode === 'Prepaid' ? total : 0)), total)
  const due = Math.max(0, total - received)
  const setCharge = (k: Editable, v: number) => setManual({ ...(manual ?? priced?.used ?? {}), [k]: v })

  function copyReceiverToSender() {
    setSameAsReceiver(false)
    // Everything except the PIN: type the sender's own PIN and city/state fill in from it.
    setSender({ ...receiver, pincode: '', city: '', state: '' })
    setSenderCust(null)
    setUseBranch(false)
    setTimeout(() => (document.querySelector('[data-sender-pin]') as HTMLInputElement | null)?.focus(), 50)
  }

  function reset() {
    setBookingDate(todayIST())
    setReceiver(empty); setReceiverCust(null); setProductType('Parcel / Box'); setWeight(''); setBoxes(1); setPickup(false); setDelivery(false); setFiles([])
    setUseBranch(true); setSameAsReceiver(false); setFromTouched(false); setSender(empty); setSenderCust(null); setMode({ transport: 'Air', service: 'Express', payment: '', cod: 0, expected: '' })
    setManual(null); setDiscount(0); setFinalize(false); setReceived(null); setPanel(null); setDone(null); setError('')
    setCarrierNo(''); setCarrierCost('') // the carrier itself stays for the next booking
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!bookingDate) return setError('Choose the booking date.')
    if (bookingDate > todayIST()) return setError('Booking date can\'t be in the future.')
    if (!isPin(originPin)) return setError('Enter a valid From PIN (the sender\'s PIN).')
    if (sameAsReceiver && originPin === receiver.pincode) return setError('Sender is the same as receiver, so the From PIN must be different from the receiver PIN.')
    if (!(w > 0)) return setError('Enter the weight.')
    if (customSender && !partyOk(sender)) { setPanel('sender'); return setError('Complete the sender, or switch back to “My branch”.') }
    if (customSender && sender.pincode === receiver.pincode) { setPanel('sender'); return setError('Sender and receiver PIN can\'t be the same.') }
    if (payMode === 'COD' && !(Number(mode.cod) > 0)) { setPanel('mode'); return setError('Enter the COD amount.') }
    if (payMode === 'Credit' && !billedId) { setPanel('mode'); return setError('Credit needs the paying party (sender) picked from the customer list.') }
    if (finalize && !(total > 0)) { setPanel('charges'); return setError('Set a rate or charges before finalizing.') }
    setBusy(true); setError('')
    try {
      let fState = fromInfo?.state ?? '', fCity = fromInfo?.city ?? ''
      if (!fState) {
        const info = await lookupPincode(fromPin)
        fState = info?.state ?? (fromPin === currentLocation?.pincode ? currentLocation?.state ?? '' : '')
        fCity = info?.city || (fromPin === currentLocation?.pincode ? currentLocation?.city ?? '' : '')
      }
      const atBranch = fromPin === currentLocation?.pincode
      const s: Party = customSender ? sender
        : sameAsReceiver ? { ...receiver, pincode: fromPin, city: fCity || '-', state: fState || '-' }
        : {
          name: branchName, company: settings?.company_name ?? '', phone: currentLocation?.phone || settings?.phone || '-',
          address: (atBranch && currentLocation?.address) || settings?.address || branchName,
          city: fCity || '-', state: fState || '-', pincode: fromPin, gstin: currentLocation?.gstin ?? '',
        }
      const charges = priced ? Object.fromEntries(CHARGE_KEYS.map((k) => [k, priced.c[k]])) : { gst_pct: settings?.default_gst_pct ?? 18, fuel_surcharge_pct: settings?.default_fuel_pct ?? 0 }
      const row = {
        booking_date: bookingDate || todayIST(), location_id: currentLocation?.id ?? null, is_quick: true,
        ...(tp ? {
          is_third_party: true, third_party_carrier: carrier || null, third_party_awb: carrierNo.trim().toUpperCase() || null,
          third_party_url: carrierTrackUrl(carrier, carrierNo.trim()), carrier_cost: Number(carrierCost) || 0,
          carrier_booked_on: carrierNo.trim() ? bookingDate || todayIST() : null,
        } : {}), needs_review: !(customSender || sameAsReceiver) || !finalize,
        sender_name: s.name, sender_company: s.company || null, sender_phone: s.phone, sender_address: s.address, sender_city: s.city,
        sender_state: s.state, sender_pincode: s.pincode, sender_gstin: s.gstin || null, sender_customer_id: customSender ? senderCust?.id ?? null : sameAsReceiver ? receiverCust?.id ?? null : null,
        receiver_name: receiver.name, receiver_company: receiver.company || null, receiver_phone: receiver.phone,
        receiver_address: receiver.address, receiver_city: receiver.city, receiver_state: receiver.state, receiver_pincode: receiver.pincode,
        receiver_gstin: receiver.gstin || null, receiver_customer_id: receiverCust?.id ?? null,
        bill_to: toPay ? 'receiver' : 'sender', billed_customer_id: billedId,
        ...(toPay
          ? { billing_name: receiver.name, billing_company: receiver.company || null, billing_phone: receiver.phone, billing_address: receiver.address,
              billing_city: receiver.city, billing_state: receiver.state, billing_pincode: receiver.pincode, billing_gstin: receiver.gstin || null }
          : { billing_name: s.name, billing_company: s.company || null, billing_phone: s.phone, billing_address: s.address,
              billing_city: s.city, billing_state: s.state, billing_pincode: s.pincode, billing_gstin: s.gstin || null }),
        shipping_same_as_receiver: true,
        shipping_name: receiver.name, shipping_phone: receiver.phone, shipping_address: receiver.address,
        shipping_city: receiver.city, shipping_state: receiver.state, shipping_pincode: receiver.pincode,
        product_description: productType, product_category: productType, content_type: productType === 'Documents' ? 'Document' : 'Non-Document',
        pickup_required: pickup, delivery_required: delivery,
        transport_mode: mode.transport, service_type: mode.service, payment_mode: payMode,
        cod_amount: payMode === 'COD' ? Number(mode.cod) : 0, expected_delivery: mode.expected || null,
        pieces: n, actual_weight: w, chargeable_weight: priced?.billW ?? chargeableWeight(w, 0), chargeable_weight_manual: !!manual,
        ...charges,
        invoice_finalized: finalize, finalized_at: finalize ? new Date().toISOString() : null, finalized_by: finalize ? profile?.id ?? null : null,
        notes: finalize ? 'Quick booking: invoice finalized at booking' : 'Quick booking: estimated weight',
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
      const got = received
      if (got > 0) {
        const { error: payErr } = await supabase.from('payments').insert({ shipment_id: data.id, amount: got, method: receivedVia, notes: payMode === 'Prepaid' ? 'Paid at counter (quick booking)' : 'Received at quick booking' })
        if (payErr) throw payErr
      }
      setDone({ id: data.id as string, awb: data.awb_number as string, finalized: finalize, total, due: total - got })
      loadPending()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <div className="mx-auto max-w-lg">
        <div className="card space-y-4 p-8 text-center">
          <div className="text-sm text-emerald-700">✓ Booked{done.finalized ? ' · invoice finalized' : ''}</div>
          <div className="font-mono text-3xl font-bold">{done.awb}</div>
          <div className="flex justify-center"><Barcode value={done.awb} height={50} /></div>
          {done.finalized && (
            <div className={`rounded-xl p-3 text-sm ${done.due > 0 ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`}>
              Invoice {inr(done.total)} · {done.due > 0 ? <>payment due <b>{inr(done.due)}</b></> : 'fully paid'}
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            {done.finalized
              ? <a className="btn-ghost" href={`/shipments/${done.id}/invoice`} target="_blank" rel="noreferrer"><Ic.Print /> Invoice</a>
              : <a className="btn-ghost" href={`/shipments/${done.id}/receipt`} target="_blank" rel="noreferrer"><Ic.Receipt /> Receipt</a>}
            <a className="btn-ghost" href={`/shipments/${done.id}/label`} target="_blank" rel="noreferrer"><Ic.Label /> Labels</a>
            <button className="btn-primary" onClick={reset}><Ic.Plus /> Next booking</button>
          </div>
        </div>
      </div>
    )
  }

  const chargeInput = (k: Editable, label: string, unit = '₹') => (
    <label className="block"><span className="label">{label}</span>
      <div className="relative">
        <input className="input pr-7" type="number" min={0} step="0.01" value={priced ? priced.used[k] || '' : ''} onChange={(e) => setCharge(k, Number(e.target.value))} />
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">{unit}</span>
      </div></label>
  )

  const senderSummary = customSender ? (sender.name ? `${sender.name} · ${sender.pincode || 'no PIN'}` : 'Incomplete')
    : sameAsReceiver ? `Same as receiver · PIN ${fromPin || '—'}` : `My branch · PIN ${fromPin || '—'}`
  const modeSummary = `${mode.transport} · ${mode.service} · ${payMode}${payMode === 'COD' && mode.cod ? ` ${inr(mode.cod)}` : ''}`
  const chargeSummary = !priced ? (!(w > 0) ? 'Enter the weight' : 'Enter receiver PIN') : total > 0 ? `${manual ? 'Manual' : 'Rate card'} · ${inr(total)}` : 'No rate card match'

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2"><Ic.Quick size={22} className={tp ? 'text-indigo-600' : 'text-brand-600'} /> Quick booking
            {tp && <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-semibold text-white">Third party</span>}</h1>
          <p className="mt-0.5 truncate text-sm text-slate-500">From {customSender && sender.name ? sender.name : sameAsReceiver && receiver.name ? receiver.name : branchName} ({originPin || '—'}{!customSender && fromInfo ? `, ${fromInfo.city || fromInfo.state}` : ''})</p>
        </div>
        <Link to="/shipments?review=1" className="shrink-0 rounded-full bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100">Needs details · {pending}</Link>
      </div>

      <form onSubmit={submit} className="card overflow-hidden">
        <div className="grid divide-y divide-slate-100 lg:grid-cols-2 lg:divide-x lg:divide-y-0">
          {/* Receiver */}
          <section className="space-y-2.5 p-5">
            <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Receiver</h2>
              {!receiverCust && <button type="button" className="text-xs font-medium text-brand-600 hover:underline" onClick={() => setAdding('receiver')}>+ New customer</button>}</div>
            <CustomerPicker selectedId={receiverCust?.id ?? null} selectedLabel={receiverCust?.label}
              onPick={(c) => { setReceiverCust({ id: c.id, label: c.company || c.name }); setReceiver(fromCustomer(c)) }} onClear={() => setReceiverCust(null)} />
            <PartyFields v={receiver} set={setReceiver} />
            <label className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${sameAsReceiver ? 'border-brand-500 bg-brand-50' : 'border-slate-200'} ${customSender ? 'opacity-50' : ''}`}
              title={customSender ? 'A different sender is entered in the Sender panel' : ''}>
              <input type="checkbox" disabled={customSender} checked={sameAsReceiver && !customSender} onChange={(e) => setSameAsReceiver(e.target.checked)} />
              Sender same as receiver <span className="text-xs text-slate-500">(sender PIN = From PIN)</span>
            </label>
          </section>

          {/* Shipment */}
          <section className="space-y-2.5 p-5">
            <h2 className="text-sm font-semibold">Shipment</h2>
            <div className="grid grid-cols-6 gap-2">
              <label className="relative col-span-3 sm:col-span-2" title="Sender's PIN. Defaults to your location; type to change.">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">From</span>
                <input className={`input pl-12 font-mono ${customSender ? 'bg-slate-100' : ''}`} maxLength={6} inputMode="numeric" required
                  disabled={customSender} value={customSender ? sender.pincode : fromPin}
                  onChange={(e) => { setFromTouched(true); setFromPin(e.target.value.replace(/\D/g, '')) }} />
              </label>
              <label className="relative col-span-3 sm:col-span-2" title="Booking date (today by default)">
                <span className="pointer-events-none absolute left-3 top-1/2 hidden -translate-y-1/2 text-xs text-slate-400 sm:block">Date</span>
                <input className={`input px-2 sm:pl-11 ${bookingDate !== todayIST() ? 'border-amber-400 bg-amber-50 font-semibold text-amber-900' : ''}`} type="date" required
                  max={todayIST()} value={bookingDate} onChange={(e) => setBookingDate(e.target.value)} />
              </label>
              <select className="input col-span-6 sm:col-span-2" value={productType} onChange={(e) => setProductType(e.target.value)}>{PRODUCT_TYPES.map((p) => <option key={p}>{p}</option>)}</select>
              <div className="col-span-3 flex">
                <button type="button" className="btn-ghost rounded-r-none px-3" onClick={() => setBoxes(Math.max(1, boxes - 1))}>−</button>
                <input className="input rounded-none text-center" type="number" min={1} max={999} required value={boxes} onChange={(e) => setBoxes(Number(e.target.value))} title="No. of boxes" />
                <button type="button" className="btn-ghost rounded-l-none px-3" onClick={() => setBoxes(boxes + 1)}><Ic.Plus /></button>
              </div>
              <div className="relative col-span-3">
                <input className="input pr-9" type="number" min={0.01} step="0.01" required value={weight} onChange={(e) => setWeight(e.target.value)} placeholder={finalize ? 'Weight *' : 'Est. weight *'} />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">kg</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-2 text-sm ${pickup ? 'border-brand-500 bg-brand-50' : 'border-slate-200'}`}>
                <input type="checkbox" checked={pickup} onChange={(e) => setPickup(e.target.checked)} /> Pickup</label>
              <label className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-2 text-sm ${delivery ? 'border-brand-500 bg-brand-50' : 'border-slate-200'}`}>
                <input type="checkbox" checked={delivery} onChange={(e) => setDelivery(e.target.checked)} /> Delivery</label>
              {files.map((f, i) => (
                <span key={f.url} className="relative h-9 w-9 overflow-hidden rounded-lg border">
                  <img src={f.url} className="h-full w-full object-cover" />
                  <button type="button" className="absolute inset-0 grid place-items-center bg-black/40 text-white opacity-0 hover:opacity-100" onClick={() => setFiles(files.filter((_, j) => j !== i))}><X size={14} /></button>
                </span>
              ))}
              {files.length < 3 && (
                <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-500 hover:border-brand-500" title="Product photo (optional)">
                  <Ic.Camera /> Photo
                  <input type="file" accept="image/*" capture="environment" multiple className="hidden"
                    onChange={(e) => { const add = Array.from(e.target.files ?? []).slice(0, 3 - files.length); setFiles([...files, ...add.map((file) => ({ file, url: URL.createObjectURL(file) }))]); e.target.value = '' }} />
                </label>
              )}
            </div>
            {tp && (
              <div className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Third-party carrier</div>
                <div className="grid grid-cols-6 gap-2">
                  <select className="input col-span-6 sm:col-span-2" value={carrier} onChange={(e) => setCarrier(e.target.value)} title="Carrier">
                    {[...new Set([carrier, ...CARRIER_LIST].filter(Boolean))].map((c) => <option key={c}>{c}</option>)}
                  </select>
                  <input className="input col-span-4 font-mono uppercase placeholder:font-sans placeholder:normal-case sm:col-span-3" value={carrierNo} onChange={(e) => setCarrierNo(e.target.value)}
                    placeholder="Tracking ID (or add later)" title="The carrier's tracking / consignment number. Printed on the invoice." />
                  <div className="relative col-span-2 sm:col-span-1" title="The carrier's charge (₹), added to the invoice total">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-slate-400">₹</span>
                    <input className="input pl-6" type="number" min={0} step="0.01" placeholder="Charge" value={carrierCost} onChange={(e) => setCarrierCost(e.target.value)} />
                  </div>
                </div>
              </div>
            )}
            <div className="space-y-2 pt-1">
              <div className="text-xs font-medium uppercase tracking-wide text-slate-400">Optional</div>
              <Extra icon={<User size={17} />} label="Sender" summary={senderSummary} active={customSender} onClick={() => setPanel('sender')} />
              <div className="flex gap-2">
                <Extra icon={<Truck size={17} />} label="Mode & payment" summary={modeSummary} active={!!mode.payment || mode.transport !== 'Air' || mode.service !== 'Express'} onClick={() => setPanel('mode')} />
                <Extra icon={<IndianRupee size={17} />} label="Charges" summary={chargeSummary} active={!!manual} onClick={() => setPanel('charges')} />
              </div>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 bg-slate-50 px-5 py-3.5">
          <Toggle checked={finalize} onChange={setFinalize} label="Finalize invoice" hint={finalize ? 'Tax invoice can be printed straight away' : 'Otherwise a receipt with the estimate'} />
          <div className="ml-auto text-right text-sm">
            {error ? <span className="text-red-600">{error}</span> : total > 0 ? (
              <><div className="text-lg font-bold leading-tight">{inr(total)}</div>
                <div className="text-xs">{due > 0
                  ? <span className="font-medium text-rose-600">Due {inr(due)}{received > 0 ? ` · paid ${inr(received)}` : ''}</span>
                  : <span className="font-medium text-emerald-700">Paid at counter</span>}{!finalize && <span className="text-slate-500"> · estimate</span>}</div></>
            ) : <span className="text-xs text-slate-400">AWB generated on save</span>}
          </div>
          <button type="button" className="btn-ghost" onClick={reset}>Clear</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Booking…' : finalize ? 'Book & finalize' : 'Book & get AWB'}</button>
        </div>
      </form>

      {/* ── Side panels ── */}
      {panel === 'sender' && (
        <Drawer title="Sender" subtitle="Also used as the billing address." onClose={() => setPanel(null)}
          footer={<button className="btn-primary" onClick={() => setPanel(null)}>Done</button>}>
          <div className="inline-flex rounded-lg bg-slate-100 p-1 text-sm">
            <button type="button" onClick={() => setUseBranch(true)} className={`rounded-md px-3 py-1.5 ${useBranch ? 'bg-white shadow-sm' : 'text-slate-600'}`}>My branch</button>
            <button type="button" onClick={() => { setUseBranch(false); setSameAsReceiver(false) }} className={`rounded-md px-3 py-1.5 ${!useBranch ? 'bg-white shadow-sm' : 'text-slate-600'}`}>Enter sender</button>
          </div>
          {useBranch ? (
            <p className="text-sm text-slate-500">{sameAsReceiver
              ? <>Sender and billing are the <b>receiver</b> ({receiver.name || '—'}) with PIN <b>{fromPin || '—'}</b>.</>
              : <>Sender and billing are recorded as <b>{branchName}</b> with PIN <b>{fromPin || '—'}</b>. Change the PIN in the “From” box on the form.</>}</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-ghost btn-sm" disabled={!receiver.name} onClick={copyReceiverToSender}><Copy size={15} /> Same as receiver (except PIN)</button>
                {!senderCust && <button type="button" className="btn-ghost btn-sm" onClick={() => setAdding('sender')}><Ic.Plus /> New customer</button>}
              </div>
              <CustomerPicker selectedId={senderCust?.id ?? null} selectedLabel={senderCust?.label}
                onPick={(c) => { setSenderCust({ id: c.id, label: c.company || c.name }); setSender(fromCustomer(c)) }} onClear={() => setSenderCust(null)} />
              <PartyFields v={sender} set={setSender} required={false} pinAttr={{ 'data-sender-pin': '' }} />
              <input className="input" placeholder="GSTIN (optional, for the invoice)" maxLength={15} value={sender.gstin} onChange={(e) => setSender({ ...sender, gstin: e.target.value.toUpperCase() })} />
              {sender.pincode && sender.pincode === receiver.pincode && <p className="text-xs text-red-600">The sender PIN must be different from the receiver PIN.</p>}
              <p className="text-xs text-slate-500">The sender's PIN is the origin for pricing. Pick the sender from the customer list to book on credit.</p>
            </>
          )}
        </Drawer>
      )}

      {panel === 'mode' && (
        <Drawer title="Mode & payment" onClose={() => setPanel(null)} footer={<button className="btn-primary" onClick={() => setPanel(null)}>Done</button>}>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="label">Transport</span>
              <select className="input" value={mode.transport} onChange={(e) => setMode({ ...mode, transport: e.target.value })}>{MODES.map((m) => <option key={m}>{m}</option>)}</select></label>
            <label className="block"><span className="label">Service</span>
              <select className="input" value={mode.service} onChange={(e) => setMode({ ...mode, service: e.target.value })}>{SERVICES.map((m) => <option key={m}>{m}</option>)}</select></label>
            <label className="block"><span className="label">Payment mode</span>
              <select className="input" value={mode.payment} onChange={(e) => { setMode({ ...mode, payment: e.target.value }); setReceived(null) }}>
                <option value="">Auto ({autoPay})</option>{PAYMENT_MODES.map((m) => <option key={m}>{m}</option>)}
              </select></label>
            <label className="block"><span className="label">Expected delivery</span>
              <input className="input" type="date" value={mode.expected} onChange={(e) => setMode({ ...mode, expected: e.target.value })} /></label>
            <div className="col-span-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              {{
                Prepaid: <><b>Prepaid:</b> the sender pays at the counter now. The full amount is recorded as received, so nothing is due.</>,
                'To Pay': <><b>To Pay</b> (default): the receiver pays on delivery. The invoice is billed to the receiver and shows as <b>due</b> until it's collected; you're asked to collect it when the booking is marked Delivered.</>,
                COD: <><b>COD:</b> collect the goods value from the receiver on delivery and pass it to the sender. Freight is billed to the sender.</>,
                Credit: <><b>Credit:</b> a saved B2B customer pays later. The invoice is added to their dues (Customers & Dues) with their credit days.</>,
              }[payMode]}
            </div>
            {payMode === 'COD' && (
              <label className="col-span-2 block"><span className="label">COD amount to collect (₹)</span>
                <input className="input" type="number" min={0} value={mode.cod || ''} onChange={(e) => setMode({ ...mode, cod: Number(e.target.value) })} /></label>
            )}
          </div>
        </Drawer>
      )}

      {panel === 'charges' && (
        <Drawer title="Charges & invoice" onClose={() => setPanel(null)} footer={<button className="btn-primary" onClick={() => setPanel(null)}>Done</button>}>
          {!priced ? <p className="text-sm text-slate-500">To price this booking, enter {[!(w > 0) && 'the weight', !isPin(receiver.pincode) && 'the receiver PIN'].filter(Boolean).join(' and ') || 'the details'} first.</p> : (
            <>
              <div className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm ${manual ? 'bg-amber-50 text-amber-900' : 'bg-brand-50/60'}`}>
                <span>{manual ? 'Manual charges' : priced.q?.card ? `Rate card: ${priced.q.origin?.name ?? '?'} → ${priced.q.dest?.name ?? '?'}${priced.q.destOda ? ' (extra-mile)' : ''}`
                  : priced.q && rates ? <><b>No rate card matched.</b> {explainNoMatch(rates, priced.q, mode.transport, mode.service)}</> : 'No rate card match: enter a rate'}</span>
                {manual && <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-brand-700" onClick={() => setManual(null)}><RotateCcw size={13} /> Rate card</button>}
              </div>
              <div className="grid grid-cols-3 gap-3">
                {chargeInput('rate_per_kg', 'Rate / kg')}
                {chargeInput('fuel_surcharge_pct', 'Fuel', '%')}
                {chargeInput('docket_charge', 'Docket')}
                {chargeInput('pickup_charge', 'Pickup')}
                {chargeInput('handling_charge', 'Handling')}
                {chargeInput('packaging_charge', 'Packaging')}
                {chargeInput('extra_mile_charge', 'Extra-mile')}
                {chargeInput('cod_charge', 'COD charge')}
                {chargeInput('insurance_charge', 'Insurance')}
                {chargeInput('other_charges', 'Other')}
                <label className="block"><span className="label">Discount</span><input className="input" type="number" min={0} value={discount || ''} onChange={(e) => setDiscount(Number(e.target.value))} /></label>
                {chargeInput('gst_pct', 'GST', '%')}
              </div>
              <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
                <div className="flex justify-between"><span>Freight ({priced.billW} kg × {inr(priced.used.rate_per_kg)})</span><span>{inr(priced.c.freight_charge)}</span></div>
                <div className="flex justify-between"><span>Taxable value</span><span>{inr(priced.c.taxable_value)}</span></div>
                <div className="flex justify-between"><span>GST</span><span>{inr(priced.c.cgst + priced.c.sgst + priced.c.igst)}</span></div>
                <div className="flex justify-between border-t border-slate-200 pt-1 text-base font-bold"><span>Total</span><span>{inr(total)}</span></div>
              </div>
              <div className={`space-y-3 rounded-xl border p-3 ${finalize ? 'border-emerald-300 bg-emerald-50/60' : 'border-slate-200'}`}>
                <Toggle checked={finalize} onChange={setFinalize} label="Finalize invoice now" hint="Weight becomes final, charges lock, tax invoice can be printed." />
              </div>
              <div className="space-y-3 rounded-xl border border-slate-200 p-3">
                <div className="text-sm font-medium">Payment <span className="font-normal text-slate-500">· {payMode}</span></div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block"><span className="label">Received now</span>
                    <input className="input" type="number" min={0} max={total} value={receivedOverride ?? (payMode === 'Prepaid' ? total : '')} placeholder="0"
                      onChange={(e) => setReceived(e.target.value === '' ? 0 : Number(e.target.value))} /></label>
                  <label className="block"><span className="label">Via</span>
                    <select className="input" value={receivedVia} onChange={(e) => setReceivedVia(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
                </div>
                <div className="flex justify-between text-sm"><span>Due</span><b className={due > 0 ? 'text-rose-600' : 'text-emerald-700'}>{due > 0 ? inr(due) : 'Nothing due'}</b></div>
                <p className="text-xs text-slate-500">{payMode === 'Prepaid' ? 'Prepaid is paid at the counter, so the full amount is recorded as received.' : `${payMode}: the full amount stays due until it's collected.`}{!finalize && ' Based on the estimate; any difference after weighing shows as due or extra paid.'}</p>
              </div>
            </>
          )}
        </Drawer>
      )}

      {adding && (
        <CustomerFormModal
          initial={{ ...(adding === 'receiver' ? receiver : sender), customer_type: (adding === 'receiver' ? receiver : sender).gstin ? 'B2B' : 'B2C' }}
          onClose={() => setAdding(null)}
          onSaved={async (cid, label) => {
            const { data } = await supabase.from('customer_balances').select('*').eq('id', cid).single()
            const p = data ? fromCustomer(data as CustomerBalance) : null
            if (adding === 'receiver') { setReceiverCust({ id: cid, label }); if (p) setReceiver(p) }
            else { setSenderCust({ id: cid, label }); if (p) setSender(p); setUseBranch(false) }
            setAdding(null)
          }} />
      )}
    </div>
  )
}