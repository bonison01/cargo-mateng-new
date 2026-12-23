// /home/claude/cargoflow/src/pages/ShipmentDetail.tsx
import { Ic, PdfIcon } from '../components/icons'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate, fmtDateTime, inr } from '../lib/charges'
import type { Parcel, Payment, Shipment, ShipmentEvent } from '../lib/types'
import { usePhotoUrls } from '../lib/photos'
import PaymentModal from '../components/PaymentModal'
import WeighModal from '../components/WeighModal'
import EditShipmentModal from '../components/EditShipmentModal'
import { Barcode, Section, Spinner, StatusBadge } from '../components/ui'
import StatusModal from '../components/StatusModal'
import { BAG_RELEASED, statusGate } from '../lib/shipmentRules'
import PayLinkSection from '../components/PayLinkSection'
import DeleteCodeModal from '../components/DeleteCodeModal'

/** A box with the bag it is in (boxes of one booking can be in different bags). */
type BoxRow = Parcel & { bag_id?: string | null; delivered_at?: string | null; bags?: { bag_code: string; status: string } | null }

type CustLite = { id: string; customer_code: string | null; customer_type: string | null; name: string; company: string | null }

/** Link to a B2B customer's page (their dashboard: shipments, dues, payments). Nothing for walk-in / B2C. */
function CustomerLink({ c, role }: { c?: CustLite | null; role: string }) {
  if (!c || c.customer_type !== 'B2B') return null
  return (
    <Link to={`/customers/${c.id}`} className="group mt-3 flex items-center gap-3 rounded-xl bg-violet-50 px-3 py-2.5 ring-1 ring-violet-100 transition hover:bg-violet-100">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-violet-600 text-xs font-bold text-white">B2B</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-violet-900">{c.company || c.name}</span>
        <span className="block text-xs text-violet-700">{role}{c.customer_code && <> · <span className="font-mono font-semibold">{c.customer_code}</span></>}</span>
      </span>
      <span className="shrink-0 text-xs font-medium text-violet-700 group-hover:underline">Dashboard →</span>
    </Link>
  )
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex justify-between gap-4 py-1 text-sm"><span className="text-slate-500">{k}</span><span className="text-right font-medium">{v || '—'}</span></div>
}

export default function ShipmentDetail({ shipmentId, onChanged }: { shipmentId?: string; onChanged?: () => void } = {}) {
  const params0 = useParams()
  const id = shipmentId ?? params0.id
  const embedded = !!shipmentId
  const [params] = useSearchParams()
  const nav = useNavigate()
  const { hasJob } = useAuth()
  const [s, setS] = useState<Shipment | null>(null)
  const [parcels, setParcels] = useState<BoxRow[]>([])
  const [events, setEvents] = useState<ShipmentEvent[]>([])
  const [modal, setModal] = useState(false)
  const [payments, setPayments] = useState<Payment[]>([])
  const [paying, setPaying] = useState(false)
  const [zoom, setZoom] = useState<string | null>(null)
  const [weighing, setWeighing] = useState(false)
  const [popup, setPopup] = useState(false)
  const [bagCode, setBagCode] = useState<string | null>(null)
  const [bagStatus, setBagStatus] = useState<string | null>(null)
  const photoUrls = usePhotoUrls(s?.photos)
  const [custs, setCusts] = useState<Record<string, CustLite>>({})

  const load = useCallback(async () => {
    const [a, b, c, d] = await Promise.all([
      supabase.from('shipments').select('*, bags(bag_code, status)').eq('id', id).single(),
      supabase.from('parcels').select('*, bags(bag_code, status)').eq('shipment_id', id).order('piece_no'),
      supabase.from('shipment_events').select('*').eq('shipment_id', id).order('created_at', { ascending: false }),
      supabase.from('payments').select('*').eq('shipment_id', id).order('paid_on'),
    ])
    setPayments((d.data as Payment[]) ?? [])
    // bag comes in the same request (no second round trip)
    const { bags: bag, ...row } = (a.data ?? {}) as Shipment & { bags?: { bag_code: string; status: string } | null }
    setBagCode(bag?.bag_code ?? null); setBagStatus(bag?.status ?? null)
    setS(a.data ? (row as Shipment) : null); setParcels((b.data as BoxRow[]) ?? []); setEvents((c.data as ShipmentEvent[]) ?? [])
    // customers linked to this booking (sender / receiver / billed)
    const r = row as Shipment & { sender_customer_id?: string | null; receiver_customer_id?: string | null }
    const ids = [...new Set([r.sender_customer_id, r.receiver_customer_id, r.billed_customer_id].filter((x): x is string => !!x))]
    if (ids.length) {
      const { data: cs } = await supabase.from('customers').select('id, customer_code, customer_type, name, company').in('id', ids)
      setCusts(Object.fromEntries(((cs as CustLite[]) ?? []).map((x) => [x.id, x])))
    } else setCusts({})
  }, [id])
  useEffect(() => { load() }, [load])

  // Deleting needs the delete code (checked in the database, migration 037).
  const [askDelete, setAskDelete] = useState(false)
  function remove() { if (s) setAskDelete(true) }

  if (!s) return <Spinner />
  // Boxes can be in different bags: once ANY box's bag has arrived, the booking's status is set by hand
  // (same rule as migration 035). Otherwise it moves with its lead bag.
  const arrivedBox = parcels.find((p) => p.bag_id && p.bags && BAG_RELEASED.includes(p.bags.status))
  const leadBag = arrivedBox ? { id: arrivedBox.bag_id!, code: arrivedBox.bags!.bag_code, status: arrivedBox.bags!.status } : s.bag_id && bagCode ? { id: s.bag_id, code: bagCode, status: bagStatus ?? '' } : null
  const gate = statusGate({ bag_id: leadBag?.id ?? s.bag_id, bags: leadBag ? { bag_code: leadBag.code, status: leadBag.status } : null, is_third_party: s.is_third_party, third_party_awb: s.third_party_awb })
  const paid = payments.reduce((a, p) => a + Number(p.amount), 0)
  const balance = Number(s.total_amount) - paid
  const ids = s as Shipment & { sender_customer_id?: string | null; receiver_customer_id?: string | null }
  const senderC = ids.sender_customer_id ? custs[ids.sender_customer_id] : null
  const receiverC = ids.receiver_customer_id ? custs[ids.receiver_customer_id] : null
  const billedC = s.billed_customer_id ? custs[s.billed_customer_id] : null
  const mainB2B = [senderC, billedC, receiverC].find((c) => c?.customer_type === 'B2B') ?? null
  // Boxes can be in different bags (box 1 in one bag, box 2 in another): one chip per bag.
  const boxBags = [...new Map(parcels.filter((p) => p.bag_id && p.bags).map((p) => [p.bag_id!, { id: p.bag_id!, code: p.bags!.bag_code, boxes: parcels.filter((q) => q.bag_id === p.bag_id).map((q) => q.piece_no) }])).values()]
  const unbagged = parcels.filter((p) => !p.bag_id).length
  const split = parcels.length > 1 && (boxBags.length > 1 || (boxBags.length === 1 && unbagged > 0))

  return (
    <div className={`@container ${embedded ? 'space-y-5' : 'mx-auto max-w-6xl space-y-6'}`}>
      {!embedded && params.get('created') && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          ✓ Shipment booked. AWB <b className="font-mono">{s.awb_number}</b> generated with {parcels.length} parcel AWB{parcels.length > 1 ? 's' : ''}.
        </div>
      )}

      <div className="card flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <div className="text-xs uppercase tracking-wide text-slate-500">AWB number</div>
          <div className="font-mono text-2xl font-bold">{s.awb_number}</div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500"><StatusBadge status={s.status} /> {s.invoice_number} · Booked {fmtDate(s.booking_date)}
            {s.invoice_finalized ? <span className="rounded bg-emerald-100 px-1.5 text-xs text-emerald-700">Invoice final</span> : <span className="rounded bg-amber-100 px-1.5 text-xs text-amber-800">Estimate</span>}
            {s.booked_via === 'web' && <span className="rounded bg-sky-100 px-1.5 text-xs font-medium text-sky-800" title="The customer booked this on the website">Booked online</span>}
            {split
              ? <>{boxBags.map((b) => <Link key={b.id} to={`/bags/${b.id}`} className="rounded bg-violet-100 px-1.5 font-mono text-xs text-violet-700" title={`Box ${b.boxes.join(', ')} in this bag`}><Ic.Bag /> {b.code} <span className="font-sans">· box {b.boxes.join(', ')}</span></Link>)}
                  {unbagged > 0 && <span className="rounded bg-amber-100 px-1.5 text-xs text-amber-800">{unbagged} box{unbagged > 1 ? 'es' : ''} not in a bag</span>}</>
              : bagCode && <Link to={`/bags/${s.bag_id}`} className="rounded bg-violet-100 px-1.5 font-mono text-xs text-violet-700"><Ic.Bag /> {bagCode}</Link>}
            {mainB2B && <Link to={`/customers/${mainB2B.id}`} className="rounded bg-violet-600 px-1.5 text-xs font-medium text-white hover:bg-violet-700" title="Open the customer's dashboard">B2B · {mainB2B.customer_code || mainB2B.company || mainB2B.name} →</Link>}
          </div>
        </div>
        <Barcode value={s.awb_number} height={45} />
        <div className="flex flex-wrap gap-2">
          {hasJob('operations') && (gate.kind === 'bag'
            ? <Link to={`/bags/${leadBag?.id ?? s.bag_id}`} className="btn-ghost" title={gate.reason}><Ic.Lock size={15} /> Status via bag {leadBag?.code ?? bagCode}</Link>
            : <button className="btn-primary" onClick={() => setModal(true)} title={gate.kind === 'prebag' ? gate.reason : arrivedBox && split ? `Box ${arrivedBox.piece_no} has arrived in ${arrivedBox.bags!.bag_code}, so the status can be updated here` : undefined}>Update status</button>)}
          {hasJob('operations') && arrivedBox && split && gate.kind === 'free' && <span className="self-center text-xs text-emerald-700">Box {arrivedBox.piece_no} arrived ({arrivedBox.bags!.bag_code})</span>}
          {hasJob('booking', 'accounts', 'quick_booking') && <button className="btn-ghost" onClick={() => setPopup(true)}>Edit</button>}
          {hasJob('booking', 'accounts', 'quick_booking') && !s.invoice_finalized && <button className="btn-primary" onClick={() => setWeighing(true)}><Ic.Weigh /> Weigh & finalize</button>}
          <a className="btn-ghost" href={`/shipments/${s.id}/receipt`} target="_blank" rel="noreferrer"><Ic.Receipt /> Receipt</a>
          {s.invoice_finalized && <a className="btn-ghost" href={`/shipments/${s.id}/invoice`} target="_blank" rel="noreferrer"><PdfIcon /> Invoice</a>}
          <a className="btn-ghost" href={`/shipments/${s.id}/label`} target="_blank" rel="noreferrer"><Ic.Label /> Labels</a>
          {hasJob('admin') && <button className="btn-ghost text-red-600" onClick={remove}>Delete</button>}
        </div>
      </div>

      <div className="grid gap-6 @4xl:grid-cols-3">
        <Section title="Sender">
          {senderC?.customer_type === 'B2B'
            ? <Link to={`/customers/${senderC.id}`} className="font-semibold text-violet-800 hover:underline">{s.sender_name}</Link>
            : <p className="font-semibold">{s.sender_name}</p>}
          {s.sender_company && <p className="text-sm">{s.sender_company}</p>}
          <p className="mt-1 text-sm text-slate-600">{s.sender_address}<br />{s.sender_city}, {s.sender_state} – {s.sender_pincode}</p>
          <p className="mt-2 text-sm"><Ic.Phone /> {s.sender_phone}{s.sender_email && <> · {s.sender_email}</>}</p>
          {s.sender_gstin && <p className="text-xs text-slate-500">GSTIN {s.sender_gstin}</p>}
          <CustomerLink c={senderC} role="Sender's account" />
        </Section>
        <Section title="Receiver">
          {receiverC?.customer_type === 'B2B'
            ? <Link to={`/customers/${receiverC.id}`} className="font-semibold text-violet-800 hover:underline">{s.receiver_name}</Link>
            : <p className="font-semibold">{s.receiver_name}</p>}
          {s.receiver_company && <p className="text-sm">{s.receiver_company}</p>}
          <p className="mt-1 text-sm text-slate-600">{s.receiver_address}<br />{s.receiver_city}, {s.receiver_state} – {s.receiver_pincode}</p>
          <p className="mt-2 text-sm"><Ic.Phone /> {s.receiver_phone}{s.receiver_email && <> · {s.receiver_email}</>}</p>
          {s.receiver_gstin && <p className="text-xs text-slate-500">GSTIN {s.receiver_gstin}</p>}
          <CustomerLink c={receiverC} role="Receiver's account" />
        </Section>
        <Section title="Service">
          <Row k="Mode" v={`${s.transport_mode} · ${s.service_type}`} />
          <Row k="Payment" v={s.payment_mode} />
          <Row k="Pickup required" v={s.pickup_required ? 'Yes — collect from sender' : 'No (drop-off)'} />
          <Row k="Door delivery" v={s.delivery_required ? 'Yes' : 'No — self-collect at branch'} />
          {s.payment_mode === 'COD' && <Row k="COD amount" v={inr(s.cod_amount)} />}
          <Row k="Pickup" v={fmtDate(s.pickup_date)} />
          <Row k="Expected delivery" v={fmtDate(s.expected_delivery)} />
          {s.delivered_at && <Row k="Delivered" v={fmtDateTime(s.delivered_at)} />}
          {(s.is_third_party || s.third_party_carrier || s.third_party_awb) && (
            <Row k={s.is_third_party ? 'Booked via' : 'Third-party'} v={<>{s.third_party_carrier} <span className="font-mono font-semibold">{s.third_party_awb || '(no tracking ID yet)'}</span>{s.third_party_url && <> · <a className="text-brand-600" href={s.third_party_url} target="_blank" rel="noreferrer">track ↗</a></>}</>} />
          )}
          {s.is_third_party && Number(s.carrier_cost) > 0 && (
            <Row k={`${s.third_party_carrier || 'Carrier'} charges`} v={<>{inr(s.carrier_cost)} <span className="text-xs text-slate-500">(included in the invoice total)</span></>} />
          )}
        </Section>
      </div>

      <div className="grid gap-6 @2xl:grid-cols-2">
        <Section title={`Billing address (${s.bill_to === 'other' ? 'other party' : `same as ${s.bill_to}`})`}>
          <p className="font-semibold">{s.billing_company || s.billing_name}</p>
          {s.billing_company && <p className="text-sm">{s.billing_name}</p>}
          <p className="text-sm text-slate-600">{s.billing_address}, {s.billing_city}, {s.billing_state} – {s.billing_pincode}</p>
          {s.billing_gstin && <p className="text-xs text-slate-500">GSTIN {s.billing_gstin}</p>}
          {billedC?.customer_type === 'B2B' && billedC.id !== senderC?.id && billedC.id !== receiverC?.id
            ? <CustomerLink c={billedC} role="Billed to this account" />
            : s.billed_customer_id && <Link className="mt-2 inline-block text-sm text-brand-600" to={`/customers/${s.billed_customer_id}`}>View customer account & dues →</Link>}
        </Section>
        <Section title={`Shipping address${s.shipping_same_as_receiver ? ' (same as receiver)' : ''}`}>
          <p className="font-semibold">{s.shipping_name || s.receiver_name}</p>
          <p className="text-sm text-slate-600">{s.shipping_address || s.receiver_address}, {s.shipping_city || s.receiver_city}, {s.shipping_state || s.receiver_state} – {s.shipping_pincode || s.receiver_pincode}</p>
          <p className="text-sm"><Ic.Phone /> {s.shipping_phone || s.receiver_phone}</p>
        </Section>
      </div>

      <div className="grid gap-6 @4xl:grid-cols-3">
        <div className="space-y-6 @4xl:col-span-2">
          <Section title="Product & parcels">
            <div className="mb-4 grid gap-x-8 @lg:grid-cols-2">
              <Row k="Contents" v={s.product_description} />
              <Row k="Category" v={s.product_category} />
              <Row k="Type" v={s.content_type} />
              <Row k="HSN" v={s.hsn_code} />
              <Row k="Declared value" v={inr(s.declared_value)} />
              <Row k="Cust. invoice / E-way" v={s.customer_invoice_no} />
              <Row k="Weight (actual / vol / chargeable)" v={`${s.actual_weight} / ${s.volumetric_weight} / ${s.chargeable_weight} kg`} />
              <Row k="Fragile" v={s.is_fragile ? 'Yes' : 'No'} />
            </div>
            <table className="w-full">
              <thead className="bg-slate-50"><tr><th className="th">Parcel AWB</th><th className="th">Contents</th><th className="th">Dimensions</th><th className="th">Actual</th><th className="th">Vol.</th>{boxBags.length > 0 && <th className="th">Bag</th>}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {parcels.map((p) => (
                  <tr key={p.id}>
                    <td className="td font-mono">{p.awb_number}</td>
                    <td className="td">{p.description || '—'}</td>
                    <td className="td">{p.length_cm}×{p.breadth_cm}×{p.height_cm} cm</td>
                    <td className="td">{p.actual_weight} kg</td>
                    <td className="td">{p.volumetric_weight} kg</td>
                    {boxBags.length > 0 && <td className="td">{p.delivered_at
                      ? <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-500">Delivered{p.bags && <span className="font-mono"> · {p.bags.bag_code}</span>}</span>
                      : p.bag_id && p.bags
                      ? <Link to={`/bags/${p.bag_id}`} className="font-mono text-xs text-violet-700 hover:underline">{p.bags.bag_code}</Link>
                      : <span className="text-xs text-amber-700">Not in a bag</span>}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
            {s.notes && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><Ic.Note /> {s.notes}</p>}
            {s.photos?.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {s.photos.map((p) => photoUrls[p] && (
                  <button key={p} onClick={() => setZoom(photoUrls[p])} className="h-24 w-24 overflow-hidden rounded-lg border">
                    <img src={photoUrls[p]} className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </Section>

          <Section title="Charges">
            <Row k={`Freight (${s.chargeable_weight} kg × ${inr(s.rate_per_kg)})`} v={inr(s.freight_charge)} />
            <Row k={`Fuel surcharge ${s.fuel_surcharge_pct}%`} v={inr(s.fuel_surcharge)} />
            {s.docket_charge > 0 && <Row k="Docket" v={inr(s.docket_charge)} />}
            {s.pickup_charge > 0 && <Row k="Pickup" v={inr(s.pickup_charge)} />}
            {s.handling_charge > 0 && <Row k="Handling" v={inr(s.handling_charge)} />}
            {Number(s.packaging_charge) > 0 && <Row k="Packaging" v={inr(s.packaging_charge)} />}
            {s.extra_mile_charge > 0 && <Row k="Extra-mile delivery" v={inr(s.extra_mile_charge)} />}
            {s.cod_charge > 0 && <Row k="COD charge" v={inr(s.cod_charge)} />}
            {s.insurance_charge > 0 && <Row k="Insurance / FOV" v={inr(s.insurance_charge)} />}
            {s.other_charges > 0 && <Row k="Other" v={inr(s.other_charges)} />}
            {s.discount > 0 && <Row k="Discount" v={`– ${inr(s.discount)}`} />}
            <Row k="Taxable value" v={inr(s.taxable_value)} />
            {s.igst > 0 ? <Row k={`IGST ${s.gst_pct}%`} v={inr(s.igst)} /> : <><Row k={`CGST ${s.gst_pct / 2}%`} v={inr(s.cgst)} /><Row k={`SGST ${s.gst_pct / 2}%`} v={inr(s.sgst)} /></>}
            <div className="mt-2 flex justify-between border-t pt-2 text-lg font-bold"><span>Total</span><span>{inr(s.total_amount)}</span></div>
          </Section>

          <Section title="Payments" right={hasJob('accounts', 'booking') && balance > 0 && <button className="btn-primary btn-sm" onClick={() => setPaying(true)}><Ic.Plus /> Record payment</button>}>
            {payments.map((p) => (
              <Row key={p.id} k={`${fmtDate(p.paid_on)} · ${p.method}${p.reference ? ` · ${p.reference}` : ''}`} v={inr(p.amount)} />
            ))}
            {!payments.length && <p className="text-sm text-slate-400">No payments recorded.</p>}
            <div className={`mt-2 flex justify-between border-t pt-2 font-bold ${balance > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
              <span>{balance > 0 ? 'Balance due' : 'Fully paid'}</span><span>{inr(Math.max(0, balance))}</span>
            </div>
            {/* online payment: Razorpay link + UPI QR, Copy message / WhatsApp (says "via <carrier>" for third-party) */}
            {s.status !== 'Cancelled' && (balance > 0 || payments.some((p) => p.method === 'Razorpay')) && (
              <div className="mt-4 border-t pt-4">
                <PayLinkSection s={s} balance={s.invoice_finalized ? Math.max(0, balance) : 0} onPaid={() => { load(); onChanged?.() }} />
              </div>
            )}
          </Section>
        </div>

        <Section title="Tracking history">
          <ol className="relative ml-2 border-l-2 border-slate-200">
            {events.map((e, i) => (
              <li key={e.id} className="mb-5 ml-5">
                <span className={`absolute -left-[7px] mt-1 h-3 w-3 rounded-full ${i === 0 ? 'bg-brand-600 ring-4 ring-brand-100' : 'bg-slate-300'}`} />
                <StatusBadge status={e.status} />
                <div className="mt-1 text-xs text-slate-500">{fmtDateTime(e.created_at)}{e.location && ` · ${e.location}`}</div>
                {e.remarks && <div className="text-sm text-slate-700">{e.remarks}</div>}
              </li>
            ))}
          </ol>
        </Section>
      </div>

      {weighing && <WeighModal s={s} onClose={() => setWeighing(false)} onSaved={() => { setWeighing(false); load(); onChanged?.() }} />}
      {popup && <EditShipmentModal s={s} onClose={() => setPopup(false)} onSaved={() => { setPopup(false); load(); onChanged?.() }} />}
      {paying && <PaymentModal shipmentId={s.id} defaultAmount={balance} onClose={() => setPaying(false)} onSaved={() => { setPaying(false); load() }} />}
      {zoom && <div className="fixed inset-0 z-50 grid place-items-center bg-black/80 p-6" onClick={() => setZoom(null)}><img src={zoom} className="max-h-full max-w-full rounded-lg" /></div>}
      {askDelete && <DeleteCodeModal ids={[s.id]} awbs={[s.awb_number]} onClose={() => setAskDelete(false)} onDeleted={() => { setAskDelete(false); nav('/shipments') }} />}
      {modal && <StatusModal shipmentId={s.id} awb={s.awb_number} current={s.status} allowed={gate.allowed} note={gate.kind === 'prebag' ? gate.reason : undefined} onClose={() => setModal(false)} onSaved={() => { setModal(false); load(); onChanged?.() }} />}
    </div>
  )
}