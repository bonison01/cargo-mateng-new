// /home/claude/cargoflow/src/pages/ShipmentForm.tsx
import { Ic } from '../components/icons'
import { useEffect, useMemo, useState, type Dispatch, type FormEvent, type ReactNode, type SetStateAction } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { CARRIER_LIST, carrierTrackUrl, useNetwork } from '../lib/network'
import { chargeableWeight, computeCharges, inr, r2, volumetric } from '../lib/charges'
import { quote, useRates } from '../lib/rates'
import { isPin, lookupPincode, type PinInfo } from '../lib/pincode'
import { MAX_PHOTOS, PHOTO_BUCKET, uploadPhotos, usePhotoUrls } from '../lib/photos'
import {
  CARRIERS, CONTENT_TYPES, INDIAN_STATES, MODES, PARTY_KEYS, PAYMENT_METHODS, PAYMENT_MODES, SERVICES,
  type Bag, type BillTo, type ChargeFields, type CompanySettings, type CustomerBalance, type Parcel, type Party, type Shipment,
} from '../lib/types'
import { Field, Input, Section, Select, Spinner } from '../components/ui'
import CustomerPicker from '../components/CustomerPicker'
import CustomerFormModal from '../components/CustomerFormModal'
import { cleanPhone, onPhone, phoneAttrs } from '../lib/phone'

type Prefix = 'sender' | 'receiver' | 'billing' | 'shipping'
interface CustLink { id: string; label: string }

/** Company settings rarely change: keep them for the life of the page so the form opens without waiting for them. */
let settingsCache: CompanySettings | null = null

const emptyParty: Party = { name: '', company: '', phone: '', email: '', address: '', city: '', state: '', pincode: '', gstin: '' }
const emptyParcel = (n: number): Parcel => ({ piece_no: n, description: '', length_cm: 0, breadth_cm: 0, height_cm: 0, actual_weight: 0, volumetric_weight: 0 })
const emptyCharges: ChargeFields = {
  rate_per_kg: 0, freight_charge: 0, fuel_surcharge_pct: 0, fuel_surcharge: 0, docket_charge: 0, pickup_charge: 0,
  cod_charge: 0, handling_charge: 0, packaging_charge: 0, extra_mile_charge: 0, insurance_charge: 0, other_charges: 0, discount: 0,
  taxable_value: 0, gst_pct: 18, cgst: 0, sgst: 0, igst: 0, total_amount: 0,
}

function partyFrom(row: Record<string, unknown>, p: Prefix): Party {
  const o = {} as Record<string, string>
  for (const k of PARTY_KEYS) o[k] = (row[`${p}_${k}`] as string | null) ?? ''
  o.phone = cleanPhone(o.phone)
  return o as unknown as Party
}
function partyTo(p: Party, prefix: Prefix) {
  return Object.fromEntries(PARTY_KEYS.map((k) => [`${prefix}_${k}`, p[k] === '' ? null : p[k]]))
}
const partyFromCustomer = (c: CustomerBalance): Party => ({
  name: c.name, company: c.company ?? '', phone: cleanPhone(c.phone), email: c.email ?? '', address: c.address ?? '',
  city: c.city ?? '', state: c.state ?? '', pincode: c.pincode ?? '', gstin: c.gstin ?? '',
})
const custLabel = (c: { company?: string | null; name: string }) => c.company || c.name

/** Set a pincode on a party and auto-fill city/state from the lookup. */
async function applyPin(pin: string, set: Dispatch<SetStateAction<Party>>, onInfo?: (i: PinInfo | null) => void) {
  set((p) => ({ ...p, pincode: pin }))
  if (!isPin(pin)) { onInfo?.(null); return }
  const info = await lookupPincode(pin)
  onInfo?.(info)
  if (info) set((p) => (p.pincode === pin ? { ...p, state: info.state, city: info.city || p.city } : p))
}

function PinHint({ pin, state, city, served }: { pin: string; state: string; city: string; served?: boolean | null }) {
  if (!pin) return null
  if (!isPin(pin)) return <p className="mt-1 text-xs text-red-500">Enter a valid 6-digit PIN</p>
  if (served === false) return <p className="mt-1 text-xs font-medium text-red-600">We don’t serve this PIN code. Add it to a zone in Business Settings → Pricing.</p>
  return <p className="mt-1 text-xs text-emerald-700">{state ? `${[city, state].filter(Boolean).join(', ')}` : 'Looking up…'}</p>
}

function PartyFields({
  value, setValue, disabled, top,
}: { value: Party; setValue: Dispatch<SetStateAction<Party>>; disabled?: boolean; top?: ReactNode }) {
  const set = (k: keyof Party) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setValue((p) => ({ ...p, [k]: e.target.value }))
  return (
    <fieldset disabled={disabled} className="space-y-3">
      {top}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input label="Name *" required value={value.name} onChange={set('name')} />
        <Input label="Company" value={value.company} onChange={set('company')} />
        <Input label="Phone *" required {...phoneAttrs} value={cleanPhone(value.phone)} onChange={onPhone(set('phone'))} />
        <Input label="Email" type="email" value={value.email} onChange={set('email')} />
        <Field label="Address *" className="sm:col-span-2">
          <textarea className="input" rows={2} required value={value.address} onChange={set('address')} />
        </Field>
        <Field label="PIN code *">
          <input className="input" required pattern="[1-9][0-9]{5}" maxLength={6} inputMode="numeric" value={value.pincode}
            onChange={(e) => applyPin(e.target.value.replace(/\D/g, ''), setValue)} />
        </Field>
        <Input label="City *" required value={value.city} onChange={set('city')} />
        <Select label="State * (auto from PIN)" required options={['', ...INDIAN_STATES]} value={value.state} onChange={set('state')} />
        <Input label="GSTIN" maxLength={15} value={value.gstin} onChange={(e) => setValue((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))} />
      </div>
    </fieldset>
  )
}

function PartySummary({ p }: { p: Party }) {
  if (!p.name) return <p className="text-sm text-slate-400">Fill in the party details above.</p>
  return (
    <div className="rounded-lg bg-slate-50 p-3 text-sm">
      <div className="font-semibold">{p.company || p.name}</div>
      {p.company && <div>{p.name}</div>}
      <div className="text-slate-600">{p.address}, {p.city}, {p.state} – {p.pincode}</div>
      <div className="text-slate-600"><Ic.Phone /> {p.phone}{p.gstin && ` · GSTIN ${p.gstin}`}</div>
    </div>
  )
}

interface FormProps {
  /** When set, edits this shipment instead of the one in the URL (used by the edit popup). */
  shipmentId?: string
  onDone?: () => void
  onCancel?: () => void
}

export default function ShipmentForm({ shipmentId, onDone, onCancel }: FormProps = {}) {
  const params = useParams()
  const id = shipmentId ?? params.id
  const isEdit = !!id
  const embedded = !!onDone
  const nav = useNavigate()
  const { hasJob, currentLocation } = useAuth()
  const canBook = hasJob('booking', 'quick_booking')

  const [settings, setSettings] = useState<CompanySettings | null>(settingsCache)
  const [loading, setLoading] = useState(true)
  const [routeDone, setRouteDone] = useState(isEdit)
  const [awb, setAwb] = useState('')

  const [sender, setSender] = useState<Party>(emptyParty)
  const [receiver, setReceiver] = useState<Party>(emptyParty)
  const [senderCust, setSenderCust] = useState<CustLink | null>(null)
  const [receiverCust, setReceiverCust] = useState<CustLink | null>(null)
  const [saveSender, setSaveSender] = useState(false)
  const [saveReceiver, setSaveReceiver] = useState(false)

  const [billTo, setBillTo] = useState<BillTo>('sender')
  const [otherBilling, setOtherBilling] = useState<Party>(emptyParty)
  const [otherCust, setOtherCust] = useState<CustLink | null>(null)
  const [saveOther, setSaveOther] = useState(false)
  const [shipSame, setShipSame] = useState(true)
  const [shipping, setShipping] = useState<Party>(emptyParty)
  const [billedBal, setBilledBal] = useState<CustomerBalance | null>(null)

  const [product, setProduct] = useState({
    product_description: '', product_category: '', content_type: 'Non-Document', hsn_code: '',
    declared_value: 0, customer_invoice_no: '', is_fragile: false,
  })
  const [mode, setMode] = useState({
    transport_mode: 'Air', service_type: 'Express', payment_mode: 'Prepaid', cod_amount: 0,
    pickup_required: false, delivery_required: false,
    pickup_date: new Date().toISOString().slice(0, 10), expected_delivery: '', notes: '',
  })
  const [tp, setTp] = useState({ third_party_carrier: '', third_party_awb: '', third_party_url: '' })
  // Booked through another carrier (India Post…)? New bookings follow the header switch; edits keep the booking's own setting.
  const { tp: tpMode } = useNetwork()
  const [isTP, setIsTP] = useState(tpMode)
  const [carrierCost, setCarrierCost] = useState('')
  const [carrierOn, setCarrierOn] = useState<string | null>(null)
  useEffect(() => { if (!isEdit) setIsTP(tpMode) }, [tpMode]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (isTP && !isEdit && settings) setTp((x) => (x.third_party_carrier ? x : { ...x, third_party_carrier: settings.default_carrier || 'India Post' })) }, [isTP, settings]) // eslint-disable-line react-hooks/exhaustive-deps
  const [parcels, setParcels] = useState<Parcel[]>([emptyParcel(1)])
  const [removed, setRemoved] = useState<string[]>([])
  const [cwOverride, setCwOverride] = useState<number | null>(null)

  const [photos, setPhotos] = useState<string[]>([])
  const [newPhotos, setNewPhotos] = useState<{ file: File; url: string }[]>([])
  const [removedPhotos, setRemovedPhotos] = useState<string[]>([])
  const photoUrls = usePhotoUrls(photos)

  const [charges, setCharges] = useState<ChargeFields>(emptyCharges)
  const [received, setReceived] = useState<number | null>(null)
  const [receivedMethod, setReceivedMethod] = useState('Cash')
  const [finalizeNow, setFinalizeNow] = useState(false)
  const rates = useRates(isTP) // the booking's own side: own network or third-party pricing
  const [autoPrice, setAutoPrice] = useState(!isEdit)
  const [minFreight, setMinFreight] = useState(0)
  const [finalized, setFinalized] = useState(false)
  const [bags, setBags] = useState<Bag[]>([])
  const [bagId, setBagId] = useState('')
  const [origBag, setOrigBag] = useState('')
  const [origCw, setOrigCw] = useState(0)
  // A finalized invoice fixes the charges and chargeable weight; the actual weight can still be corrected.
  const chargesLocked = isEdit && finalized
  // Once it is also in a bag, boxes and their sizes are fixed too (actual weight stays editable).
  const priceLocked = chargesLocked && !!origBag
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [addingFor, setAddingFor] = useState<null | { party: Party; link: (l: CustLink) => void }>(null)

  // ── initial load ──
  // Settings come from a page-level cache when possible. For an edit, the booking, its boxes and the
  // settings load together (one wave). The form shows as soon as the booking arrives; the bag list fills in afterwards.
  useEffect(() => {
    let alive = true
    ;(async () => {
      const settingsP: Promise<CompanySettings> = settingsCache
        ? Promise.resolve(settingsCache)
        : Promise.resolve(supabase.from('company_settings').select('*').eq('id', 1).single())
            .then(({ data }) => { settingsCache = data as CompanySettings; return settingsCache })

      if (!isEdit) {
        const cs = await settingsP
        if (!alive) return
        setSettings(cs)
        setCharges({ ...emptyCharges, gst_pct: cs?.default_gst_pct ?? 18, fuel_surcharge_pct: cs?.default_fuel_pct ?? 0, docket_charge: cs?.default_docket_charge ?? 0 })
        applyPin(currentLocation?.pincode || cs?.default_origin_pincode || '110001', setSender)
        applyPin(cs?.default_destination_pincode || '795001', setReceiver)
        setLoading(false)
        return
      }

      const [cs, { data: s }, { data: ps }] = await Promise.all([
        settingsP,
        supabase.from('shipments').select('*').eq('id', id).single(),
        supabase.from('parcels').select('*').eq('shipment_id', id).order('piece_no'),
      ])
      if (!alive) return
      setSettings(cs)
      const sh = s as Shipment
      const row = sh as unknown as Record<string, unknown>
      setAwb(sh.awb_number)
      setSender(partyFrom(row, 'sender')); setReceiver(partyFrom(row, 'receiver'))
      if (sh.sender_customer_id) setSenderCust({ id: sh.sender_customer_id, label: sh.sender_company || sh.sender_name })
      if (sh.receiver_customer_id) setReceiverCust({ id: sh.receiver_customer_id, label: sh.receiver_company || sh.receiver_name })
      setBillTo(sh.bill_to ?? 'sender')
      if (sh.bill_to === 'other') {
        setOtherBilling(partyFrom(row, 'billing'))
        if (sh.billed_customer_id) setOtherCust({ id: sh.billed_customer_id, label: sh.billing_company || sh.billing_name || '' })
      }
      setShipSame(sh.shipping_same_as_receiver ?? true)
      if (!sh.shipping_same_as_receiver) setShipping(partyFrom(row, 'shipping'))
      setProduct({
        product_description: sh.product_description, product_category: sh.product_category ?? '', content_type: sh.content_type,
        hsn_code: sh.hsn_code ?? '', declared_value: sh.declared_value, customer_invoice_no: sh.customer_invoice_no ?? '', is_fragile: sh.is_fragile,
      })
      setMode({
        transport_mode: sh.transport_mode, service_type: sh.service_type, payment_mode: sh.payment_mode, cod_amount: sh.cod_amount,
        pickup_required: sh.pickup_required, delivery_required: sh.delivery_required,
        pickup_date: sh.pickup_date ?? '', expected_delivery: sh.expected_delivery ?? '', notes: sh.notes ?? '',
      })
      setTp({ third_party_carrier: sh.third_party_carrier ?? '', third_party_awb: sh.third_party_awb ?? '', third_party_url: sh.third_party_url ?? '' })
      setIsTP(!!sh.is_third_party); setCarrierCost(sh.carrier_cost ? String(sh.carrier_cost) : ''); setCarrierOn(sh.carrier_booked_on ?? null)
      setParcels(((ps as Parcel[]) ?? []).length ? (ps as Parcel[]) : [emptyParcel(1)])
      if (sh.chargeable_weight_manual) setCwOverride(Number(sh.chargeable_weight))
      setPhotos(sh.photos ?? [])
      setFinalized(!!sh.invoice_finalized)
      setOrigCw(Number(sh.chargeable_weight))
      setBagId(sh.bag_id ?? ''); setOrigBag(sh.bag_id ?? '')
      const c = {} as Record<string, number>
      for (const k of Object.keys(emptyCharges)) c[k] = Number(row[k] ?? 0)
      setCharges(c as unknown as ChargeFields)
      if (c.freight_charge > r2(c.rate_per_kg * Number(sh.chargeable_weight))) setMinFreight(c.freight_charge)
      setLoading(false)

      // bag dropdown: loaded after the form is already visible
      Promise.resolve(supabase.from('bags').select('*').eq('status', 'Open').order('created_at', { ascending: false }).limit(50))
        .then(async ({ data }) => {
          let list = (data as Bag[]) ?? []
          if (sh.bag_id && !list.some((b) => b.id === sh.bag_id)) {
            const { data: cur } = await supabase.from('bags').select('*').eq('id', sh.bag_id).single()
            if (cur) list = [cur as Bag, ...list]
          }
          if (alive) setBags(list)
        })
    })()
    return () => { alive = false }
  }, [id, isEdit]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── derived ──
  const billingParty = billTo === 'sender' ? sender : billTo === 'receiver' ? receiver : otherBilling
  const billedLink = billTo === 'sender' ? senderCust : billTo === 'receiver' ? receiverCust : otherCust
  const billedSaveFlag = billTo === 'sender' ? saveSender : billTo === 'receiver' ? saveReceiver : saveOther
  const shippingParty = shipSame ? receiver : shipping

  useEffect(() => {
    if (!billedLink) { setBilledBal(null); return }
    supabase.from('customer_balances').select('*').eq('id', billedLink.id).single().then(({ data }) => setBilledBal(data as CustomerBalance))
  }, [billedLink?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const divisor = mode.transport_mode === 'Air' ? settings?.vol_divisor_air ?? 5000 : settings?.vol_divisor_surface ?? 4000
  const parcelsCalc = useMemo(() => parcels.map((p) => ({ ...p, volumetric_weight: volumetric(p, divisor) })), [parcels, divisor])
  const totalActual = r2(parcelsCalc.reduce((a, p) => a + Number(p.actual_weight || 0), 0))
  const totalVol = r2(parcelsCalc.reduce((a, p) => a + p.volumetric_weight, 0))
  const autoCw = chargeableWeight(totalActual, totalVol)
  const chargeable = chargesLocked ? origCw : cwOverride ?? autoCw
  const supplierState = settings?.state || sender.state
  const intraState = !!billingParty.state && billingParty.state === supplierState
  // Zone-wise auto pricing from Business Settings → rate card.
  const q = useMemo(() => (rates && autoPrice && !chargesLocked && settings ? quote(rates, {
    originPin: sender.pincode, originState: sender.state, destPin: shippingParty.pincode, destState: shippingParty.state,
    mode: mode.transport_mode, service: mode.service_type, weight: chargeable, boxes: parcels.length,
    pickup: mode.pickup_required, delivery: mode.delivery_required, cod: mode.payment_mode === 'COD', codAmount: Number(mode.cod_amount),
    fragile: product.is_fragile, declared: Number(product.declared_value),
    defaults: { docket: Number(settings.default_docket_charge ?? 0), fuel: Number(settings.default_fuel_pct ?? 0) },
  }) : null), [rates, autoPrice, chargesLocked, settings, sender.pincode, sender.state, shippingParty.pincode, shippingParty.state, mode, chargeable, parcels.length, product.is_fragile, product.declared_value])
  useEffect(() => {
    // Only when a rate card matches; otherwise keep the rate/charges already on the booking (don't wipe them to 0).
    if (!q?.card) return
    setMinFreight(q.minFreight)
    setCharges((c) => {
      const n = { ...c, ...q.charges }
      return (Object.keys(q.charges) as (keyof typeof q.charges)[]).some((k) => c[k] !== n[k]) ? n : c
    })
  }, [q])
  const billWeight = chargesLocked ? origCw : q?.card ? q.billWeight : chargeable
  // third party: the carrier's charge (India Post etc.) is part of the invoice
  const calc = useMemo(() => computeCharges({ ...charges, carrier_cost: isTP ? Number(carrierCost) || 0 : 0 }, billWeight, intraState, minFreight),
    [charges, billWeight, intraState, minFreight, isTP, carrierCost])
  const autoReceived = mode.payment_mode === 'Prepaid' ? calc.total_amount : 0
  const receivedNow = received ?? autoReceived
  const overLimit = billedBal && Number(billedBal.credit_limit) > 0 && Number(billedBal.due) + calc.total_amount > Number(billedBal.credit_limit)

  // Only PINs that fall inside a pricing zone (the ones on your rate cards) can be booked.
  // /home/claude/cargoflow/src/pages/ShipmentForm.tsx
  // A route can be booked only if both PINs fall in a zone AND some rate card prices that route.
  // /home/claude/cargoflow/src/pages/ShipmentForm.tsx
  // A route can be booked only if both PINs fall in a zone AND some rate card prices that route.
  const routeCheck = useMemo(() => {
    if (!rates) return { ready: false, originOk: false, destOk: false, routeOk: false }
    const base = {
      originPin: sender.pincode, originState: sender.state, destPin: receiver.pincode, destState: receiver.state,
      weight: 1, boxes: 1, pickup: false, delivery: false, cod: false, codAmount: 0, fragile: false, declared: 0,
      defaults: { docket: 0, fuel: 0 },
    }
    const first = quote(rates, { ...base, mode: mode.transport_mode, service: mode.service_type })
    const routeOk = MODES.some((m) => SERVICES.some((s) => !!quote(rates, { ...base, mode: m, service: s }).card))
    return { ready: true, originOk: !!first.origin, destOk: !!first.dest, routeOk }
  }, [rates, sender.pincode, sender.state, receiver.pincode, receiver.state, mode.transport_mode, mode.service_type])
  
  // ── handlers ──
  const setParcel = (i: number, k: keyof Parcel, v: string) =>
    setParcels(parcels.map((p, j) => (j === i ? { ...p, [k]: k === 'description' ? v : Number(v) } : p)))
  const addParcel = () => setParcels([...parcels, emptyParcel(Math.max(0, ...parcels.map((p) => p.piece_no)) + 1)])
  const removeParcel = (i: number) => {
    const p = parcels[i]
    if (p.id) setRemoved([...removed, p.id])
    setParcels(parcels.filter((_, j) => j !== i))
  }
  const ch = (k: keyof ChargeFields) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setCharges({ ...charges, [k]: Number(e.target.value) })
    if (!['discount', 'gst_pct'].includes(k)) { setAutoPrice(false); if (k === 'rate_per_kg') setMinFreight(0) }
  }

  function addPhotos(files: FileList | null) {
    if (!files) return
    const room = MAX_PHOTOS - photos.length - newPhotos.length
    const add = Array.from(files).filter((f) => f.type.startsWith('image/')).slice(0, Math.max(0, room))
    setNewPhotos([...newPhotos, ...add.map((file) => ({ file, url: URL.createObjectURL(file) }))])
  }

  async function ensureCustomer(p: Party, link: CustLink | null, save: boolean): Promise<string | null> {
    if (link) return link.id
    if (!save) return null
    const { data: found } = await supabase.from('customers').select('id').eq('phone', p.phone).limit(1).maybeSingle()
    if (found) return found.id as string
    const { data, error } = await supabase.from('customers').insert({
      customer_type: p.gstin ? 'B2B' : 'B2C', name: p.name, company: p.company || null, phone: p.phone, email: p.email || null,
      address: p.address || null, city: p.city || null, state: p.state || null, pincode: p.pincode || null, gstin: p.gstin || null,
    }).select('id').single()
    if (error) throw error
    return data.id as string
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!parcels.length) return setError('Add at least one parcel.')
    if (mode.payment_mode === 'COD' && !mode.cod_amount) return setError('Enter the COD amount to collect.')
    if (mode.payment_mode === 'Credit' && !billedLink && !billedSaveFlag)
      return setError('Credit bookings must be billed to a customer — pick one from the list or tick “Save as customer”.')
    if (billTo === 'other' && !otherBilling.name) return setError('Fill in the billing party.')
    setSaving(true); setError('')

    try {
      // customers are looked up / created together instead of one after another
      const [senderId, receiverId, otherId] = await Promise.all([
        ensureCustomer(sender, senderCust, saveSender),
        ensureCustomer(receiver, receiverCust, saveReceiver),
        billTo === 'other' ? ensureCustomer(otherBilling, otherCust, saveOther) : Promise.resolve(null),
      ])
      const billedId = billTo === 'sender' ? senderId : billTo === 'receiver' ? receiverId : otherId

      const row = {
        ...partyTo(sender, 'sender'), ...partyTo(receiver, 'receiver'),
        ...partyTo(billingParty, 'billing'), ...partyTo(shippingParty, 'shipping'),
        sender_customer_id: senderId, receiver_customer_id: receiverId, billed_customer_id: billedId,
        bill_to: billTo, shipping_same_as_receiver: shipSame,
        ...product,
        product_category: product.product_category || null, hsn_code: product.hsn_code || null, customer_invoice_no: product.customer_invoice_no || null,
        ...mode,
        cod_amount: mode.payment_mode === 'COD' ? mode.cod_amount : 0,
        pickup_date: mode.pickup_date || null, expected_delivery: mode.expected_delivery || null, notes: mode.notes || null,
        third_party_carrier: tp.third_party_carrier || (isTP ? 'India Post' : null), third_party_awb: tp.third_party_awb.trim().toUpperCase() || null,
        third_party_url: tp.third_party_url || carrierTrackUrl(tp.third_party_carrier, tp.third_party_awb.trim()),
        is_third_party: isTP, carrier_cost: isTP ? Number(carrierCost) || 0 : 0,
        carrier_booked_on: tp.third_party_awb.trim() ? carrierOn ?? new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10) : null,
        ...((isEdit ? { needs_review: false } : { location_id: currentLocation?.id ?? null, invoice_finalized: finalizeNow }) as Record<string, unknown>),
        pieces: parcels.length, actual_weight: totalActual, volumetric_weight: totalVol,
        chargeable_weight: billWeight, chargeable_weight_manual: cwOverride !== null,
        ...calc,
      } as Record<string, unknown>
      // A finalized invoice keeps its charges and chargeable weight (Accounts un-finalize to change them).
      // Actual weight (and, before bagging, box sizes) are still saved.
      if (chargesLocked) {
        for (const k of [...Object.keys(emptyCharges), ...Object.keys(calc), 'chargeable_weight', 'chargeable_weight_manual']) delete row[k]
      }
      const parcelRows = (sid: string) => parcelsCalc.map((p, i) => ({
        shipment_id: sid, piece_no: isEdit ? p.piece_no : i + 1, description: p.description || null,
        length_cm: p.length_cm, breadth_cm: p.breadth_cm, height_cm: p.height_cm,
        actual_weight: p.actual_weight, volumetric_weight: p.volumetric_weight,
      }))

      /** Upload new photos, remove deleted ones, and save the photo list. */
      const photoWork = async (target: string) => {
        if (!canBook || !(newPhotos.length || removedPhotos.length)) return
        const uploaded = await uploadPhotos(target, newPhotos.map((p) => p.file))
        if (removedPhotos.length) await supabase.storage.from(PHOTO_BUCKET).remove(removedPhotos)
        await supabase.from('shipments').update({ photos: [...photos.filter((p) => !removedPhotos.includes(p)), ...uploaded] }).eq('id', target)
      }

      let sid = id
      if (!isEdit) {
        const { data, error } = await supabase.from('shipments').insert(row).select('id').single()
        if (error) throw error
        sid = data.id as string
        const { error: pe } = await supabase.from('parcels').insert(parcelRows(sid))
        if (pe) { await supabase.from('shipments').delete().eq('id', sid); throw pe }
        await Promise.all([
          receivedNow > 0
            ? Promise.resolve(supabase.from('payments').insert({
                shipment_id: sid, amount: Math.min(receivedNow, calc.total_amount), method: receivedMethod, notes: 'Received at booking',
              })).then(({ error: payErr }) => { if (payErr) throw payErr })
            : Promise.resolve(),
          photoWork(sid),
        ])
      } else {
        const { error } = await supabase.from('shipments').update(row).eq('id', id)
        if (error) throw error

        // boxes and photos are saved at the same time
        const parcelWork = async () => {
          if (!canBook) return
          const check = (rs: ({ error: unknown } | null)[]) => {
            const bad = rs.find((r) => r?.error)
            if (bad?.error) throw bad.error
          }
          if (priceLocked) {
            // In a bag with a final invoice: boxes are fixed, only each box's actual weight can be corrected.
            check(await Promise.all(
              parcelsCalc.filter((x) => x.id).map((p) => supabase.from('parcels').update({ actual_weight: p.actual_weight }).eq('id', p.id!)),
            ))
            return
          }
          if (removed.length) await supabase.from('parcels').delete().in('id', removed) // first, so piece numbers can't clash
          const rows = parcelRows(id!)
          const existing = parcelsCalc.filter((p) => p.id)
          const fresh = rows.filter((r) => !existing.some((p) => p.piece_no === r.piece_no))
          check(await Promise.all([
            ...existing.map((p) => supabase.from('parcels').update(rows.find((x) => x.piece_no === p.piece_no)!).eq('id', p.id!)),
            fresh.length ? supabase.from('parcels').insert(fresh) : null,
          ]))
        }
        await Promise.all([parcelWork(), photoWork(id!)])
      }

      if (isEdit && bagId !== origBag && hasJob('operations', 'booking')) {
        const r = bagId
          ? await supabase.rpc('add_to_bag', { p_bag: bagId, p_awb: awb, p_move: true })
          : await supabase.rpc('remove_from_bag', { p_shipment: sid })
        if (r.error) throw r.error
      }
      if (onDone) onDone()
      else nav(`/shipments/${sid}${isEdit ? '' : '?created=1'}`)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <Spinner />
  const lockBooking = isEdit && !hasJob('booking', 'quick_booking')

  const custTop = (
    link: CustLink | null, setLink: (l: CustLink | null) => void, setParty: Dispatch<SetStateAction<Party>>,
    save: boolean, setSave: (b: boolean) => void, party: Party,
  ) => (
    <div className="space-y-2">
      <CustomerPicker selectedId={link?.id ?? null} selectedLabel={link?.label} disabled={lockBooking}
        onPick={(c) => { setLink({ id: c.id, label: custLabel(c) }); setParty(partyFromCustomer(c)) }}
        onClear={() => setLink(null)} />
      {!link && !lockBooking && (
        <div className="flex items-center gap-3 text-xs">
          <button type="button" className="font-medium text-brand-600 hover:underline"
            onClick={() => setAddingFor({ party, link: (l) => setLink(l) })}><Ic.Plus /> Add as new customer</button>
          <label className="flex items-center gap-1.5 text-slate-500">
            <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} /> or save on booking
          </label>
        </div>
      )}
    </div>
  )

  function swap() {
    const s = sender, r = receiver, sc = senderCust, rc = receiverCust
    setSender(r); setReceiver(s); setSenderCust(rc); setReceiverCust(sc)
  }

  // ── Step 1: route by PIN (only PINs inside a pricing zone are accepted) ──
  const routeCard = (
    <Section title="Route — origin & destination PIN code"
      right={!isEdit && (
        <div className="flex gap-2">
          <button type="button" className="btn-ghost btn-sm" title="Interchange origin and destination" onClick={swap}><Ic.SwapV /> Swap</button>
          {routeDone && <button type="button" className="btn-ghost btn-sm" onClick={() => setRouteDone(false)}>Change</button>}
        </div>)}>
      {routeDone ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="rounded-lg bg-slate-100 px-3 py-1.5"><b>{sender.pincode}</b> · {sender.city || '—'}, {sender.state}</span>
          <span className="text-slate-400">→</span>
          <span className="rounded-lg bg-slate-100 px-3 py-1.5"><b>{receiver.pincode}</b> · {receiver.city || '—'}, {receiver.state}</span>
        </div>
      ) : (
        <div className="grid items-start gap-4 sm:grid-cols-[1fr_auto_1fr_auto]">
          <Field label="Origin PIN code">
            <input className="input text-lg font-semibold tracking-widest" maxLength={6} inputMode="numeric" autoFocus value={sender.pincode}
              onChange={(e) => applyPin(e.target.value.replace(/\D/g, ''), setSender)} />
            <PinHint pin={sender.pincode} state={sender.state} city={sender.city}
              served={routeCheck.ready && isPin(sender.pincode) ? routeCheck.originOk : null} />
          </Field>
          <button type="button" onClick={swap} title="Swap" className="hidden h-10 w-10 place-items-center rounded-full border border-slate-300 text-lg text-slate-500 hover:bg-slate-100 sm:mt-6 sm:grid"><Ic.Swap /> </button>
          <Field label="Destination PIN code">
            <input className="input text-lg font-semibold tracking-widest" maxLength={6} inputMode="numeric" value={receiver.pincode}
              onChange={(e) => applyPin(e.target.value.replace(/\D/g, ''), setReceiver)} />
            <PinHint pin={receiver.pincode} state={receiver.state} city={receiver.city}
              served={routeCheck.ready && isPin(receiver.pincode) ? routeCheck.destOk : null} />
          </Field>
          <button type="button" className="btn-primary sm:mt-6"
            disabled={!isPin(sender.pincode) || !isPin(receiver.pincode) || !sender.state || !receiver.state || !routeCheck.ready || !routeCheck.originOk || !routeCheck.destOk}
            onClick={() => setRouteDone(true)}>Continue →</button>
        </div>
      )}
    </Section>
  )

  if (!routeDone) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <div><h1 className="flex items-center gap-2 text-2xl font-bold">New booking{isTP && <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-semibold text-white">Third party</span>}</h1><p className="text-sm text-slate-500">Start with the origin and destination PIN codes.</p></div>
        {routeCard}
      </div>
    )
  }

  return (
    <form onSubmit={submit} className={embedded ? 'space-y-5' : 'mx-auto max-w-6xl space-y-6'}>
      <div className={embedded ? 'hidden' : ''}>
        <h1 className="flex items-center gap-2 text-2xl font-bold">{isEdit ? `Edit shipment ${awb}` : 'New booking'}
          {isTP && <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-semibold text-white">Third party</span>}</h1>
        <p className="text-sm text-slate-500">{isEdit ? 'AWB numbers cannot be changed.' : 'An AWB number is generated for the shipment and each parcel when you save.'}</p>
      </div>
      {routeCard}

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Sender (Consignor)" right={!lockBooking && (
          <button type="button" className="btn-ghost btn-sm" onClick={() => { setSender({ ...receiver }); setSenderCust(receiverCust) }}><Ic.Swap /> Same as receiver</button>)}>
          <PartyFields value={sender} setValue={setSender} disabled={lockBooking}
            top={custTop(senderCust, setSenderCust, setSender, saveSender, setSaveSender, sender)} />
        </Section>
        <Section title="Receiver (Consignee)" right={!lockBooking && (
          <button type="button" className="btn-ghost btn-sm" onClick={() => { setReceiver({ ...sender }); setReceiverCust(senderCust) }}><Ic.Swap /> Same as sender</button>)}>
          <PartyFields value={receiver} setValue={setReceiver} disabled={lockBooking}
            top={custTop(receiverCust, setReceiverCust, setReceiver, saveReceiver, setSaveReceiver, receiver)} />
        </Section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Billing address (invoice to)">
          <fieldset disabled={lockBooking && !hasJob('accounts')} className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {([['sender', 'Same as sender'], ['receiver', 'Same as receiver'], ['other', 'Other party']] as [BillTo, string][]).map(([k, l]) => (
                <label key={k} className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm ${billTo === k ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200'}`}>
                  <input type="radio" className="mr-1.5" checked={billTo === k} onChange={() => setBillTo(k)} />{l}
                </label>
              ))}
            </div>
            {billTo === 'other'
              ? <PartyFields value={otherBilling} setValue={setOtherBilling} top={custTop(otherCust, setOtherCust, setOtherBilling, saveOther, setSaveOther, otherBilling)} />
              : <PartySummary p={billingParty} />}
            {billedBal && (
              <div className={`rounded-lg p-3 text-sm ${overLimit ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'}`}>
                <b>{billedBal.customer_code}</b> · Outstanding {inr(billedBal.due)}{Number(billedBal.overdue) > 0 && <> (overdue {inr(billedBal.overdue)})</>}
                {Number(billedBal.credit_limit) > 0 && <> · Credit limit {inr(billedBal.credit_limit)}</>} · {billedBal.credit_days} days credit
                {overLimit && <div className="mt-1 font-semibold"><Ic.Warn /> This booking takes the customer over their credit limit.</div>}
              </div>
            )}
            {!billedBal && !billedSaveFlag && mode.payment_mode === 'Credit' && (
              <p className="text-xs text-red-600">Credit bookings need a customer: pick one or tick “Save as customer”.</p>
            )}
          </fieldset>
        </Section>
        <Section title="Shipping / delivery address">
          <fieldset disabled={lockBooking} className="space-y-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={shipSame} onChange={(e) => { setShipSame(e.target.checked); if (!e.target.checked && !shipping.name) setShipping({ ...receiver }) }} />
              Same as receiver
            </label>
            {shipSame ? <PartySummary p={receiver} /> : (
              <PartyFields value={shipping} setValue={setShipping}
                top={<button type="button" className="btn-ghost btn-sm" onClick={() => setShipping({ ...sender })}>Copy sender address</button>} />
            )}
          </fieldset>
        </Section>
      </div>

      <Section title="Product details">
        <fieldset disabled={lockBooking} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input className="sm:col-span-2" label="Description of goods *" required value={product.product_description} onChange={(e) => setProduct({ ...product, product_description: e.target.value })} />
          <Input label="Category" placeholder="Electronics, Garments…" value={product.product_category} onChange={(e) => setProduct({ ...product, product_category: e.target.value })} />
          <Select label="Content type" options={CONTENT_TYPES} value={product.content_type} onChange={(e) => setProduct({ ...product, content_type: e.target.value })} />
          <Input label="Declared value (₹)" type="number" min={0} step="0.01" value={product.declared_value} onChange={(e) => setProduct({ ...product, declared_value: Number(e.target.value) })} />
          <label className="flex items-center gap-2 pt-6 text-sm">
            <input type="checkbox" checked={product.is_fragile} onChange={(e) => setProduct({ ...product, is_fragile: e.target.checked })} /> Fragile
          </label>
          <details className="sm:col-span-2 lg:col-span-4" open={!!(product.hsn_code || product.customer_invoice_no)}>
            <summary className="cursor-pointer text-sm text-slate-500">More: HSN code, e-way bill</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Input label="HSN code" value={product.hsn_code} onChange={(e) => setProduct({ ...product, hsn_code: e.target.value })} />
              <Input label="Customer invoice / E-way bill no." value={product.customer_invoice_no} onChange={(e) => setProduct({ ...product, customer_invoice_no: e.target.value })} />
            </div>
          </details>
        </fieldset>
      </Section>

      {chargesLocked && (
        <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900"><Ic.Lock /> The invoice is final, so the charges and chargeable weight ({origCw} kg) are locked; Accounts can un-finalize to change them.
          {priceLocked ? ' It is in a bag, so boxes and sizes are fixed too, but each box\'s actual weight can still be corrected.' : ' You can still correct the actual weight and boxes; the invoice total stays the same.'}</p>
      )}
      <div className="space-y-6">
      <Section title={`Parcels (${parcels.length})`} right={!lockBooking && !priceLocked && <button type="button" className="btn-ghost btn-sm" onClick={addParcel}><Ic.Plus /> Add parcel</button>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead><tr><th className="th">#</th><th className="th">Contents</th><th className="th">L (cm)</th><th className="th">B (cm)</th><th className="th">H (cm)</th><th className="th">Actual kg</th><th className="th">Vol. kg</th><th className="th" /></tr></thead>
            <tbody>
              {parcelsCalc.map((p, i) => (
                <tr key={p.id ?? `n${p.piece_no}`}>
                  <td className="td font-mono text-xs text-slate-500">{p.awb_number ?? (isEdit ? 'new' : i + 1)}</td>
                  <td className="td"><input disabled={lockBooking || priceLocked} className="input" value={p.description} onChange={(e) => setParcel(i, 'description', e.target.value)} /></td>
                  {(['length_cm', 'breadth_cm', 'height_cm', 'actual_weight'] as const).map((k) => (
                    <td key={k} className="td w-24"><input disabled={lockBooking || (priceLocked && k !== 'actual_weight')} className="input" type="number" min={0} step="0.01" required={k === 'actual_weight'} value={p[k] || ''} onChange={(e) => setParcel(i, k, e.target.value)} /></td>
                  ))}
                  <td className="td w-20 pt-4 text-slate-600">{p.volumetric_weight}</td>
                  <td className="td">{!lockBooking && !priceLocked && parcels.length > 1 && <button type="button" className="text-red-500" onClick={() => removeParcel(i)}>✕</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 grid gap-4 rounded-lg bg-slate-50 p-4 sm:grid-cols-4">
          <div className="text-sm"><div className="text-xs text-slate-500">Actual weight</div><b>{totalActual} kg</b></div>
          <div className="text-sm"><div className="text-xs text-slate-500">Volumetric (L×B×H ÷ {divisor})</div><b>{totalVol} kg</b></div>
          <Field label={chargesLocked ? 'Chargeable weight (kg) — locked, invoice is final' : 'Chargeable weight (kg) — editable'} className="sm:col-span-2">
            <div className="flex items-center gap-2">
              <input disabled={chargesLocked} className={`input max-w-40 font-semibold ${cwOverride !== null && !chargesLocked ? 'border-amber-400 bg-amber-50' : ''}`} type="number" min={0} step="0.01"
                value={chargeable} onChange={(e) => setCwOverride(e.target.value === '' ? null : Number(e.target.value))} />
              {chargesLocked ? <span className="text-xs text-slate-400"><Ic.Lock /> Actual now {totalActual} kg · volumetric {totalVol} kg</span>
                : cwOverride !== null
                ? <button type="button" className="text-xs text-brand-600" onClick={() => setCwOverride(null)}><Ic.Reset /> Use auto ({autoCw} kg)</button>
                : <span className="text-xs text-slate-400">Auto: higher of actual / volumetric, rounded up to 0.5 kg</span>}
            </div>
          </Field>
        </div>

        <details className="mt-4" open={photos.length > 0 || !!tp.third_party_awb || isTP}>
        <summary className="cursor-pointer text-sm text-slate-500">{isTP ? 'Third-party carrier & photos' : 'Optional: photos & third-party tracking'}</summary>
        <div className="mt-3 grid gap-6 lg:grid-cols-2">
          <div>
            <div className="label">Photos (up to {MAX_PHOTOS})</div>
            <div className="flex flex-wrap gap-2">
              {photos.filter((p) => !removedPhotos.includes(p)).map((p) => (
                <div key={p} className="relative h-20 w-20 overflow-hidden rounded-lg border bg-slate-100">
                  {photoUrls[p] && <img src={photoUrls[p]} className="h-full w-full object-cover" />}
                  {!lockBooking && <button type="button" className="absolute right-0.5 top-0.5 rounded bg-black/60 px-1 text-xs text-white" onClick={() => setRemovedPhotos([...removedPhotos, p])}>✕</button>}
                </div>
              ))}
              {newPhotos.map((p, i) => (
                <div key={p.url} className="relative h-20 w-20 overflow-hidden rounded-lg border">
                  <img src={p.url} className="h-full w-full object-cover" />
                  <button type="button" className="absolute right-0.5 top-0.5 rounded bg-black/60 px-1 text-xs text-white" onClick={() => setNewPhotos(newPhotos.filter((_, j) => j !== i))}>✕</button>
                </div>
              ))}
              {!lockBooking && photos.length - removedPhotos.length + newPhotos.length < MAX_PHOTOS && (
                <label className="grid h-20 w-20 cursor-pointer place-items-center rounded-lg border-2 border-dashed border-slate-300 text-center text-xs text-slate-500 hover:border-brand-500">
                  <span><Ic.Camera /> <br />Add</span>
                  <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => { addPhotos(e.target.files); e.target.value = '' }} />
                </label>
              )}
            </div>
          </div>
          <fieldset disabled={lockBooking} className={isTP ? '-m-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3' : ''}>
            <label className="mb-2 flex cursor-pointer items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={isTP} onChange={(e) => { setIsTP(e.target.checked); if (e.target.checked && !tp.third_party_carrier) setTp({ ...tp, third_party_carrier: settings?.default_carrier || 'India Post' }) }} />
              Booked through a third-party carrier <span className="font-normal text-slate-500">(India Post etc.)</span>
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <select className="input" value={tp.third_party_carrier} onChange={(e) => setTp({ ...tp, third_party_carrier: e.target.value })}>
                {[...new Set(['', tp.third_party_carrier, ...CARRIER_LIST, ...CARRIERS.filter(Boolean)])].map((c) => <option key={c} value={c}>{c || '— Carrier —'}</option>)}
              </select>
              <input className="input font-mono uppercase placeholder:font-sans placeholder:normal-case" placeholder="Carrier tracking ID" value={tp.third_party_awb} onChange={(e) => setTp({ ...tp, third_party_awb: e.target.value })} />
              {isTP && (
                <label className="relative" title="The carrier's charge (₹), added to the invoice total">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">₹</span>
                  <input className="input pl-7" type="number" min={0} step="0.01" placeholder="Carrier charges (₹), added to invoice" value={carrierCost} disabled={chargesLocked} onChange={(e) => setCarrierCost(e.target.value)} />
                </label>
              )}
              <input className={`input ${isTP ? '' : 'sm:col-span-2'}`} type="url" placeholder="Tracking link (optional, https://…)" value={tp.third_party_url} onChange={(e) => setTp({ ...tp, third_party_url: e.target.value })} />
            </div>
            {isTP && <p className="mt-2 text-xs text-slate-500">The carrier and tracking ID are printed on the invoice, receipt and labels.</p>}
          </fieldset>
        </div>
        </details>
      </Section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Modes & schedule">
          <fieldset disabled={lockBooking} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select label="Transport mode" options={MODES} value={mode.transport_mode} onChange={(e) => setMode({ ...mode, transport_mode: e.target.value })} />
            <Select label="Service type" options={SERVICES} value={mode.service_type} onChange={(e) => setMode({ ...mode, service_type: e.target.value })} />
            <Select label="Payment mode" options={PAYMENT_MODES} value={mode.payment_mode} onChange={(e) => { setMode({ ...mode, payment_mode: e.target.value }); setReceived(null) }} />
            {mode.payment_mode === 'COD'
              ? <Input label="COD amount to collect (₹) *" type="number" min={0} step="0.01" value={mode.cod_amount} onChange={(e) => setMode({ ...mode, cod_amount: Number(e.target.value) })} />
              : <div />}
            <label className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${mode.pickup_required ? 'border-brand-500 bg-brand-50' : 'border-slate-200'}`}>
              <input type="checkbox" checked={mode.pickup_required} onChange={(e) => setMode({ ...mode, pickup_required: e.target.checked })} />
              <Ic.Truck /> Pickup required <span className="text-xs text-slate-500">(collect from sender)</span>
            </label>
            <label className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${mode.delivery_required ? 'border-brand-500 bg-brand-50' : 'border-slate-200'}`}>
              <input type="checkbox" checked={mode.delivery_required} onChange={(e) => setMode({ ...mode, delivery_required: e.target.checked })} />
              <Ic.Home /> Door delivery required <span className="text-xs text-slate-500">{mode.delivery_required ? '' : '(self-collect at branch)'}</span>
            </label>
            <Input label={mode.pickup_required ? 'Pickup date *' : 'Drop-off / booking date'} type="date" required={mode.pickup_required} value={mode.pickup_date} onChange={(e) => setMode({ ...mode, pickup_date: e.target.value })} />
            <Input label="Expected delivery" type="date" value={mode.expected_delivery} onChange={(e) => setMode({ ...mode, expected_delivery: e.target.value })} />
            <Field label="Notes / special instructions" className="sm:col-span-2">
              <textarea className="input" rows={2} value={mode.notes} onChange={(e) => setMode({ ...mode, notes: e.target.value })} />
            </Field>
          </fieldset>
          {isEdit && (
            <label className="mt-3 block"><span className="label"><Ic.Bag /> Bag code</span>
              <select className="input" disabled={!hasJob('operations', 'booking')} value={bagId} onChange={(e) => setBagId(e.target.value)}>
                <option value="">— Not in a bag —</option>
                {bags.map((b) => <option key={b.id} value={b.id} disabled={b.status !== 'Open' && b.id !== origBag}>{b.bag_code} · {b.destination ?? ''} ({b.status})</option>)}
              </select></label>
          )}
        </Section>

        <fieldset disabled={chargesLocked}>
        <Section title={chargesLocked ? 'Charges (final, locked)' : 'Charges'}>
          <div className={`mb-3 rounded-lg border p-3 text-sm ${autoPrice ? 'border-brand-200 bg-brand-50/50' : 'border-slate-200'}`}>
            <label className="flex items-center gap-2 font-medium">
              <input type="checkbox" checked={autoPrice} onChange={(e) => setAutoPrice(e.target.checked)} /> Auto-price from rate card
              {!autoPrice && <span className="text-xs font-normal text-slate-500">(manual — tick to recalculate)</span>}
            </label>
            {q && (
              <div className="mt-1 text-xs text-slate-600">
                {q.origin?.name ?? 'no zone'} → {q.dest?.name ?? 'no zone'}{q.destOda ? ` · extra-mile (${q.destOda.name})` : ''}
                {q.card ? <div>{q.lines.join(' · ')}</div> : <div className="text-amber-700">No rate card matches this route, so the rate and charges below are kept as entered. Add a zone and rate card in Business Settings → Pricing to price this route automatically.</div>}
                {q.billWeight > chargeable && <div>Billed at the card's minimum {q.billWeight} kg</div>}
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Input label="Rate / kg (₹)" type="number" min={0} step="0.01" value={charges.rate_per_kg || ''} onChange={ch('rate_per_kg')} />
            <Input label="Fuel surcharge %" type="number" min={0} step="0.01" value={charges.fuel_surcharge_pct || ''} onChange={ch('fuel_surcharge_pct')} />
            <Input label="GST %" type="number" min={0} step="0.01" value={charges.gst_pct || ''} onChange={ch('gst_pct')} />
          </div>
          <details className="mt-3" open={isEdit}>
            <summary className="cursor-pointer text-sm text-slate-500">Other charges (docket, pickup, handling, packaging, extra-mile, COD, insurance, discount)</summary>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Input label="Docket charge" type="number" min={0} step="0.01" value={charges.docket_charge || ''} onChange={ch('docket_charge')} />
              <Input label="Pickup charge" type="number" min={0} step="0.01" value={charges.pickup_charge || ''} onChange={ch('pickup_charge')} />
              <Input label="Handling charge" type="number" min={0} step="0.01" value={charges.handling_charge || ''} onChange={ch('handling_charge')} />
              <Input label="Packaging charge" type="number" min={0} step="0.01" value={charges.packaging_charge || ''} onChange={ch('packaging_charge')} />
              <Input label="Extra-mile delivery" type="number" min={0} step="0.01" value={charges.extra_mile_charge || ''} onChange={ch('extra_mile_charge')} />
              <Input label="COD charge" type="number" min={0} step="0.01" value={charges.cod_charge || ''} onChange={ch('cod_charge')} />
              <Input label="Insurance / FOV" type="number" min={0} step="0.01" value={charges.insurance_charge || ''} onChange={ch('insurance_charge')} />
              <Input label="Other charges" type="number" min={0} step="0.01" value={charges.other_charges || ''} onChange={ch('other_charges')} />
              <Input label="Discount" type="number" min={0} step="0.01" value={charges.discount || ''} onChange={ch('discount')} />
            </div>
          </details>
          <dl className="mt-4 space-y-1 rounded-lg bg-slate-50 p-4 text-sm">
            <div className="flex justify-between"><dt>Freight ({billWeight} kg × {inr(charges.rate_per_kg)}{minFreight > r2(billWeight * charges.rate_per_kg) ? `, min ${inr(minFreight)}` : ''})</dt><dd>{inr(calc.freight_charge)}</dd></div>
            <div className="flex justify-between"><dt>Fuel surcharge</dt><dd>{inr(calc.fuel_surcharge)}</dd></div>
            <div className="flex justify-between font-medium"><dt>Taxable value</dt><dd>{inr(calc.taxable_value)}</dd></div>
            {intraState ? (
              <>
                <div className="flex justify-between text-slate-600"><dt>CGST {calc.gst_pct / 2}%</dt><dd>{inr(calc.cgst)}</dd></div>
                <div className="flex justify-between text-slate-600"><dt>SGST {calc.gst_pct / 2}%</dt><dd>{inr(calc.sgst)}</dd></div>
              </>
            ) : (
              <div className="flex justify-between text-slate-600"><dt>IGST {calc.gst_pct}% <span className="text-xs">(bill-to state ≠ {supplierState || 'supplier'})</span></dt><dd>{inr(calc.igst)}</dd></div>
            )}
            <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold"><dt>Total (rounded)</dt><dd>{inr(calc.total_amount)}</dd></div>
          </dl>
          {!isEdit && (
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Input label="Amount received now (₹)" type="number" min={0} step="0.01" value={receivedNow} onChange={(e) => setReceived(Number(e.target.value))} />
              <Select label="Received via" options={PAYMENT_METHODS} value={receivedMethod} onChange={(e) => setReceivedMethod(e.target.value)} />
              <label className="col-span-2 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={finalizeNow} onChange={(e) => setFinalizeNow(e.target.checked)} />
                Finalize invoice value now <span className="text-xs text-slate-500">(otherwise a receipt with the estimate is issued; finalize later from Shipments)</span>
              </label>
              <p className="col-span-2 text-xs text-slate-500">
                Balance due on invoice: <b>{inr(Math.max(0, calc.total_amount - receivedNow))}</b>
                {calc.total_amount - receivedNow > 0 && !billedLink && !billedSaveFlag && ' — tip: link the bill-to party to a customer so this due is tracked under them.'}
              </p>
            </div>
          )}
        </Section>
        </fieldset>
      </div>


      {addingFor && (
        <CustomerFormModal
          initial={{ ...addingFor.party, customer_type: addingFor.party.gstin ? 'B2B' : 'B2C' }}
          onClose={() => setAddingFor(null)}
          onSaved={(cid, label) => { addingFor.link({ id: cid, label }); setAddingFor(null) }} />
      )}
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className={`sticky bottom-0 flex justify-end gap-2 border-t border-slate-200 bg-white/90 p-4 backdrop-blur ${embedded ? '-mx-5 -mb-5' : '-mx-4 md:-mx-8 md:px-8'}`}>
        <button type="button" className="btn-ghost" onClick={() => (onCancel ? onCancel() : nav(-1))}>Cancel</button>
        <button className="btn-primary" disabled={saving}>{saving ? 'Saving…' : isEdit ? 'Save changes' : 'Book shipment & generate AWB'}</button>
      </div>
    </form>
  )
}