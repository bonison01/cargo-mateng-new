// /home/claude/cargoflow/src/pages/Print.tsx
import { Ic } from '../components/icons'
import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Link2, X } from 'lucide-react'
import PayLinkSection from '../components/PayLinkSection'
import { LINK_OPEN, latestPayLink, type PayLink } from '../lib/payLinks'
import { useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { amountInWords, fmtDate, inr } from '../lib/charges'
import type { CompanySettings, Parcel, Payment, Shipment } from '../lib/types'
import { Barcode, Spinner } from '../components/ui'
import { Logo } from '../components/Layout'

function usePrintData(id?: string) {
  const [s, setS] = useState<Shipment | null>(null)
  const [parcels, setParcels] = useState<Parcel[]>([])
  const [co, setCo] = useState<CompanySettings | null>(null)
  const [paid, setPaid] = useState(0)
  useEffect(() => {
    const kind = window.location.pathname.split('/').pop()
    supabase.from('shipments').select('awb_number').eq('id', id).single().then(({ data }) =>
      supabase.rpc('log_activity', { p_action: 'printed', p_entity: 'shipment', p_entity_id: id, p_label: (data as { awb_number: string } | null)?.awb_number ?? null, p_summary: `Printed ${kind}` }))
    supabase.from('payments').select('amount').eq('shipment_id', id).then(({ data }) =>
      setPaid(((data as Pick<Payment, 'amount'>[]) ?? []).reduce((a, p) => a + Number(p.amount), 0)))
    Promise.all([
      supabase.from('shipments').select('*').eq('id', id).single(),
      supabase.from('parcels').select('*').eq('shipment_id', id).order('piece_no'),
      supabase.from('company_settings').select('*').eq('id', 1).single(),
    ]).then(([a, b, c]) => { setS(a.data as Shipment); setParcels((b.data as Parcel[]) ?? []); setCo(c.data as CompanySettings) })
  }, [id])
  return { s, parcels, co, paid }
}

function Toolbar({ title, extra }: { title: string; extra?: React.ReactNode }) {
  return (
    <div className="no-print sticky top-0 z-10 flex items-center justify-between border-b bg-white px-6 py-3">
      <span className="font-medium">{title}</span>
      <div className="flex gap-2">
        {extra}
        <button className="btn-ghost" onClick={() => window.close()}>Close</button>
        <button className="btn-primary" onClick={() => window.print()}><Ic.Print /> Print / Save PDF</button>
      </div>
    </div>
  )
}

export function InvoicePrint() {
  const { id } = useParams()
  const { s, co, paid: paidLoaded } = usePrintData(id)
  const [link, setLink] = useState<PayLink | null>(null)
  const [paidNow, setPaidNow] = useState<number | null>(null)
  const [showLink, setShowLink] = useState(false)
  useEffect(() => { if (id) latestPayLink(id).then(setLink) }, [id])
  const paid = paidNow ?? paidLoaded
  const refresh = async () => {
    if (!id) return
    setLink(await latestPayLink(id))
    const { data } = await supabase.from('payments').select('amount').eq('shipment_id', id)
    setPaidNow(((data as Pick<Payment, 'amount'>[]) ?? []).reduce((a, p) => a + Number(p.amount), 0))
  }
  if (!s || !co) return <Spinner />

  if (!s.invoice_finalized) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
        <div className="card max-w-md space-y-3 p-8 text-center">
          <div className="text-4xl"><Ic.Receipt /> </div>
          <h2 className="text-lg font-bold">Invoice not finalized yet</h2>
          <p className="text-sm text-slate-500">AWB {s.awb_number}: the invoice value is still an estimate. Finalize it from the shipments table (Finalize) to print the tax invoice.</p>
          <a className="btn-primary" href={`/shipments/${s.id}/receipt`}>Print booking receipt instead</a>
        </div>
      </div>
    )
  }
  return (
    <div className="min-h-screen bg-slate-100 print:bg-white">
      <Toolbar title={`Invoice ${s.invoice_number}`}
        extra={s.status !== 'Cancelled' && (Number(s.total_amount) - paid > 0 || link) && (
          <button className="btn-ghost" onClick={() => setShowLink(true)}><Link2 size={16} /> {LINK_OPEN(link) ? 'Payment link' : 'Add payment link'}</button>
        )} />
      <div className="mx-auto my-6 max-w-[210mm] bg-white p-10 shadow print:my-0 print:p-0 print:shadow-none"><InvoiceDoc s={s} co={co} paid={paid} link={link} /></div>
      {showLink && (
        <div className="no-print fixed inset-0 z-50 flex items-start justify-center bg-slate-900/30 p-4 pt-20" onClick={() => setShowLink(false)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <div><div className="text-xs font-medium uppercase tracking-wide text-slate-400">Invoice {s.invoice_number}</div><div className="font-mono font-semibold">{s.awb_number}</div></div>
              <button className="grid h-9 w-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" onClick={() => { setShowLink(false); refresh() }}><X size={20} /></button>
            </div>
            <PayLinkSection s={s} balance={Math.max(0, Number(s.total_amount) - paid)} onPaid={refresh} />
            <p className="mt-3 text-xs text-slate-500">While the link is open, the invoice shows it with a QR code, so a printed or PDF copy can be paid by scanning.</p>
          </div>
        </div>
      )}
    </div>
  )
}

/** The tax invoice itself (used by the single page and by bulk printing). */
export function InvoiceDoc({ s, co, paid, link }: { s: Shipment; co: CompanySettings; paid: number; link?: PayLink | null }) {
  const row = s as unknown as Record<string, string>
  const b = (k: string) => row[`billing_${k}`] || row[`${s.payment_mode === 'To Pay' ? 'receiver' : 'sender'}_${k}`]
  const sh = (k: string) => row[`shipping_${k}`] || row[`receiver_${k}`]
  const balance = Number(s.total_amount) - paid
  const lines: [string, number][] = ([
    [`Freight charges (${s.chargeable_weight} kg @ ${inr(s.rate_per_kg)}/kg)`, s.freight_charge],
    [`Fuel surcharge (${s.fuel_surcharge_pct}%)`, s.fuel_surcharge],
    ['Docket charges', s.docket_charge],
    ['Pickup charges', s.pickup_charge],
    ['Handling charges', s.handling_charge],
    ['Packaging charges', s.packaging_charge],
    ['Extra-mile delivery charges', s.extra_mile_charge],
    ['COD charges', s.cod_charge],
    ['Insurance / FOV', s.insurance_charge],
    ['Other charges', s.other_charges],
    [`${s.third_party_carrier || 'Carrier'} charges${s.third_party_awb ? ` (tracking ID ${s.third_party_awb})` : ''}`, s.carrier_cost ?? 0], // third-party bookings
  ] as [string, number][]).filter(([, v]) => Number(v) > 0)

  return (
      <div className="text-[13px]">
        <div className="flex items-start justify-between border-b-2 border-ink pb-4">
          <div>
            <span className="mb-2 block"><Logo place="invoice" tone="light" /></span>
            <h1 className="text-xl font-bold">{co.company_name}</h1>
            <p className="whitespace-pre-line text-slate-600">{co.address}{co.city && `\n${co.city}, ${co.state} – ${co.pincode}`}</p>
            <p className="text-slate-600">{[co.phone, co.email].filter(Boolean).join(' · ')}</p>
            {co.gstin && <p className="font-medium">GSTIN: {co.gstin}{co.pan && ` · PAN: ${co.pan}`}</p>}
          </div>
          <div className="text-right">
            <div className="text-xl font-bold tracking-wide">TAX INVOICE</div>
            <table className="ml-auto mt-2 text-right">
              <tbody>
                <tr><td className="pr-3 text-slate-500">Invoice no.</td><td className="font-semibold">{s.invoice_number}</td></tr>
                <tr><td className="pr-3 text-slate-500">Date</td><td>{fmtDate(s.booking_date)}</td></tr>
                <tr><td className="pr-3 text-slate-500">AWB no.</td><td className="font-mono font-semibold">{s.awb_number}</td></tr>
                {showCarrier(s) && <>
                  <tr><td className="pr-3 text-slate-500">Carrier</td><td className="font-semibold">{s.third_party_carrier || '—'}</td></tr>
                  <tr><td className="pr-3 text-slate-500">Carrier tracking ID</td><td className={s.third_party_awb ? 'font-mono font-semibold' : 'italic text-slate-500'}>{s.third_party_awb || 'to be assigned'}</td></tr>
                </>}
                <tr><td className="pr-3 text-slate-500">Payment</td><td>{s.payment_mode}</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-4 border-b py-4">
          <div>
            <div className="text-xs font-semibold uppercase text-slate-500">Bill to</div>
            <p className="font-semibold">{b('company') || b('name')}</p>
            <p>{b('address')}, {b('city')}, {b('state')} – {b('pincode')}</p>
            {b('gstin') && <p>GSTIN: {b('gstin')}</p>}
            <p className="text-slate-500">Place of supply: {b('state')}</p>
          </div>
          <div>
            <div className="text-xs font-semibold uppercase text-slate-500">Consignor</div>
            <p className="font-semibold">{s.sender_name}</p>
            <p>{s.sender_city}, {s.sender_state}</p><p>{s.sender_phone}</p>
          </div>
          <div>
            <div className="text-xs font-semibold uppercase text-slate-500">Consignee</div>
            <p className="font-semibold">{s.receiver_name}</p>
            <p>{s.receiver_city}, {s.receiver_state}</p><p>{s.receiver_phone}</p>
          </div>
          <div>
            <div className="text-xs font-semibold uppercase text-slate-500">Ship to</div>
            <p className="font-semibold">{sh('name')}</p>
            <p>{sh('address')}, {sh('city')}, {sh('state')} – {sh('pincode')}</p>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2 border-b py-3 text-xs">
          <div><span className="text-slate-500">Mode:</span> {s.transport_mode} / {s.service_type}</div>
          <div><span className="text-slate-500">Pieces:</span> {s.pieces}</div>
          <div><span className="text-slate-500">Chg. weight:</span> {s.chargeable_weight} kg</div>
          <div><span className="text-slate-500">Declared value:</span> {inr(s.declared_value)}</div>
          <div><span className="text-slate-500">Pickup:</span> {s.pickup_required ? 'Yes' : 'No'} · <span className="text-slate-500">Door delivery:</span> {s.delivery_required ? 'Yes' : 'No'}</div>
          <div className="col-span-4"><span className="text-slate-500">Contents:</span> {s.product_description}{s.customer_invoice_no && ` · Ref: ${s.customer_invoice_no}`}</div>
        </div>

        <table className="mt-4 w-full border-collapse">
          <thead>
            <tr className="border-y bg-slate-50 text-left text-xs uppercase text-slate-600">
              <th className="p-2">#</th><th className="p-2">Description</th><th className="p-2">SAC</th><th className="p-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {lines.map(([d, v], i) => (
              <tr key={d} className="border-b"><td className="p-2">{i + 1}</td><td className="p-2">{d}</td><td className="p-2">{co.sac_code}</td><td className="p-2 text-right">{inr(v)}</td></tr>
            ))}
            {s.discount > 0 && <tr className="border-b"><td /><td className="p-2">Less: Discount</td><td /><td className="p-2 text-right">– {inr(s.discount)}</td></tr>}
          </tbody>
        </table>

        <div className="mt-4 flex justify-between gap-8">
          <div className="flex-1">
            <div className="text-xs text-slate-500">Amount in words</div>
            <div className="font-medium">{amountInWords(s.total_amount)}</div>
            <div className="mt-4 flex flex-wrap items-end gap-6">
              <Barcode value={s.awb_number} height={40} width={1.4} fontSize={12} />
              {showCarrier(s) && s.third_party_awb && <div><Barcode value={s.third_party_awb} height={40} width={1.2} fontSize={12} /><div className="text-center text-[10px] text-slate-500">{s.third_party_carrier} tracking</div></div>}
            </div>
          </div>
          <table className="w-72">
            <tbody>
              <tr><td className="py-1">Taxable value</td><td className="text-right">{inr(s.taxable_value)}</td></tr>
              {s.igst > 0
                ? <tr><td className="py-1">IGST @ {s.gst_pct}%</td><td className="text-right">{inr(s.igst)}</td></tr>
                : <>
                    <tr><td className="py-1">CGST @ {s.gst_pct / 2}%</td><td className="text-right">{inr(s.cgst)}</td></tr>
                    <tr><td className="py-1">SGST @ {s.gst_pct / 2}%</td><td className="text-right">{inr(s.sgst)}</td></tr>
                  </>}
              <tr><td className="py-1 text-slate-500">Round off</td><td className="text-right text-slate-500">{inr(s.total_amount - s.taxable_value - s.cgst - s.sgst - s.igst)}</td></tr>
              <tr className="border-t-2 border-ink text-base font-bold"><td className="py-2">Grand total</td><td className="text-right">{inr(s.total_amount)}</td></tr>
              {paid > 0 && <tr><td className="py-1">Amount received</td><td className="text-right">– {inr(paid)}</td></tr>}
              <tr className={balance > 0 ? 'font-bold' : 'font-semibold text-emerald-700'}><td className="py-1">{balance > 0 ? 'Balance due' : 'PAID'}</td><td className="text-right">{inr(Math.max(0, balance))}</td></tr>
            </tbody>
          </table>
        </div>

        {balance > 0 && link && LINK_OPEN(link) && <PayOnline url={link.short_url} amount={balance} />}

        <div className="mt-10 flex items-end justify-between border-t pt-4">
          <div className="max-w-md whitespace-pre-line text-xs text-slate-500"><b className="text-slate-700">Terms & conditions</b>{'\n'}{co.invoice_terms}</div>
          <div className="text-center text-xs">
            <div className="mb-12 font-semibold">For {co.company_name}</div>
            <div className="border-t border-slate-400 px-8 pt-1">Authorised signatory</div>
          </div>
        </div>
        <p className="mt-6 text-center text-[11px] text-slate-400">This is a computer-generated invoice.</p>
      </div>
  )
}

/** Third-party bookings (or any booking handed to a carrier) show the carrier and its tracking ID. */
export const showCarrier = (s: Shipment) => !!s.is_third_party || !!s.third_party_awb

/** One label per box. Use the parcel's own AWB when it exists, otherwise the master AWB. */
export function labelList(s: Shipment, parcels: Parcel[]) {
  const total = Math.max(1, Number(s.pieces) || 1, parcels.length)
  const sorted = [...parcels].sort((a, b) => a.piece_no - b.piece_no) // box N = Nth parcel, even after a box was removed
  const list = Array.from({ length: total }, (_, i) => sorted[i]
    ?? ({ piece_no: i + 1, awb_number: s.awb_number, actual_weight: Math.round((Number(s.actual_weight) / total) * 100) / 100 } as Parcel))
  return { total, list, avg: !parcels.length && total > 1 }
}

export function LabelPrint() {
  const { id } = useParams()
  const { s, parcels, co } = usePrintData(id)
  if (!s || !co) return <Spinner />
  const { total, list, avg } = labelList(s, parcels)
  return (
    <div className="min-h-screen bg-slate-100 print:bg-white">
      <Toolbar title={`Labels — ${total} box${total > 1 ? 'es' : ''}`} />
      <div className="mx-auto flex max-w-[110mm] flex-col items-center gap-6 py-6 print:gap-0 print:py-0">
        {list.map((p) => <div key={p.piece_no} className="break-after-page"><LabelCard s={s} p={p} n={p.piece_no} total={total} avg={avg} /></div>)}
      </div>
    </div>
  )
}

/** Box label: no logo and no phone numbers (receiver or sender) are printed on it. */
export function LabelCard({ s, p, n, total, avg }: { s: Shipment; p: Parcel; n: number; total: number; avg: boolean }) {
  return (
          <div className="w-[100mm] border-2 border-ink bg-white text-[12px] print:border-2">
            <div className="flex items-center justify-end border-b-2 border-ink px-3 py-2">
              <span className="rounded bg-ink px-2 py-0.5 text-xs font-bold text-white">{s.transport_mode.toUpperCase()} · {s.service_type.toUpperCase()}</span>
            </div>
            <div className="border-b-2 border-ink py-1.5 text-center text-2xl font-black leading-none tracking-tight">
              BOX {n} <span className="text-base font-bold">OF</span> {total}
            </div>
            <div className="flex flex-col items-center border-b-2 border-ink py-3">
              <Barcode value={p.awb_number ?? s.awb_number} height={60} width={1.7} />
              <div className="mt-1 text-xs">Master AWB: <b className="font-mono">{s.awb_number}</b></div>
            </div>
            {showCarrier(s) && (
              <div className="flex items-center justify-between gap-2 border-b-2 border-ink px-3 py-1.5">
                <span className="text-xs font-bold uppercase">{s.third_party_carrier || 'Carrier'}</span>
                <span className="font-mono text-sm font-bold">{s.third_party_awb || '________________'}</span>
              </div>
            )}
            <div className="border-b-2 border-ink px-3 py-2">
              <div className="text-[10px] font-semibold uppercase text-slate-500">Deliver to</div>
              <div className="text-base font-bold">{s.shipping_name || s.receiver_name}</div>
              {(s.shipping_company || s.receiver_company) && <div>{s.shipping_company || s.receiver_company}</div>}
              <div>{s.shipping_address || s.receiver_address}</div>
              <div className="font-semibold">{s.shipping_city || s.receiver_city}, {s.shipping_state || s.receiver_state} – <span className="text-lg">{s.shipping_pincode || s.receiver_pincode}</span></div>
              {!s.delivery_required && <div className="mt-1 font-bold"><Ic.Flag /> HOLD AT BRANCH — SELF COLLECT</div>}
            </div>
            <div className="grid grid-cols-2 border-b-2 border-ink">
              <div className="border-r-2 border-ink px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-slate-500">From</div>
                <div className="font-semibold">{s.sender_name}</div>
                <div>{s.sender_city} – {s.sender_pincode}</div>
              </div>
              <div className="px-3 py-2">
                <div>Weight: <b>{p.actual_weight} kg</b>{avg ? ' (avg)' : ''}</div>
                <div>Date: {fmtDate(s.booking_date)}</div>
                {s.is_fragile && <div className="font-bold text-red-600"><Ic.Warn /> FRAGILE</div>}
              </div>
            </div>
            <div className={`px-3 py-2 text-center text-base font-bold ${s.payment_mode === 'COD' ? 'bg-ink text-white' : ''}`}>
              {s.payment_mode === 'COD' ? `COLLECT COD: ${inr(s.cod_amount)}` : s.payment_mode.toUpperCase()}
            </div>
          </div>
  )
}

/** Booking receipt — shows only the ESTIMATED invoice value. Always printable. */
export function ReceiptPrint() {
  const { id } = useParams()
  const { s, co, paid } = usePrintData(id)
  if (!s || !co) return <Spinner />
  return (
    <div className="min-h-screen bg-slate-100 print:bg-white">
      <Toolbar title={`Receipt — ${s.awb_number}`} />
      <div className="mx-auto my-6 w-[148mm] bg-white p-8 shadow print:my-0 print:p-0 print:shadow-none"><ReceiptDoc s={s} co={co} paid={paid} /></div>
    </div>
  )
}

export function ReceiptDoc({ s, co, paid }: { s: Shipment; co: CompanySettings; paid: number }) {
  const est = Number(s.total_amount)
  return (
      <div className="text-[13px]">
        <div className="flex items-start justify-between border-b-2 border-ink pb-3">
          <div>
            <span className="mb-1.5 block"><Logo place="receipt" tone="light" /></span>
            <div className="text-base font-bold">{co.company_name}</div>
            <div className="text-xs text-slate-600">{[co.phone, co.email].filter(Boolean).join(' · ')}</div>
            {co.gstin && <div className="text-xs">GSTIN {co.gstin}</div>}
          </div>
          <div className="text-right">
            <div className="font-bold tracking-wide">BOOKING RECEIPT</div>
            <div className="text-xs text-slate-500">{fmtDate(s.booking_date)}</div>
          </div>
        </div>
        <div className="flex flex-col items-center border-b py-3">
          <Barcode value={s.awb_number} height={50} width={1.6} />
          <div className="mt-1 text-xs text-slate-500">Consignment / AWB no.</div>
          {showCarrier(s) && (
            <div className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-center">
              <span className="text-xs text-slate-500">Sent via <b className="text-ink">{s.third_party_carrier || 'carrier'}</b> · tracking ID </span>
              {s.third_party_awb ? <b className="font-mono">{s.third_party_awb}</b> : <i className="text-slate-500">to be assigned</i>}
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-4 border-b py-3">
          <div><div className="text-[10px] font-semibold uppercase text-slate-500">From</div><b>{s.sender_name}</b><div>{s.sender_city} – {s.sender_pincode}</div></div>
          <div><div className="text-[10px] font-semibold uppercase text-slate-500">To</div><b>{s.receiver_name}</b><div>{s.receiver_city} – {s.receiver_pincode}</div><div>{s.receiver_phone}</div></div>
        </div>
        <table className="my-3 w-full text-sm">
          <tbody>
            <tr><td className="py-0.5 text-slate-500">Contents</td><td className="text-right">{s.product_description}</td></tr>
            <tr><td className="py-0.5 text-slate-500">No. of boxes</td><td className="text-right">{s.pieces}</td></tr>
            <tr><td className="py-0.5 text-slate-500">{s.invoice_finalized ? 'Chargeable weight' : 'Estimated weight'}</td><td className="text-right">{s.invoice_finalized ? s.chargeable_weight : s.actual_weight} kg</td></tr>
            <tr><td className="py-0.5 text-slate-500">Service</td><td className="text-right">{s.transport_mode} · {s.service_type}{s.pickup_required ? ' · Pickup' : ''}{s.delivery_required ? ' · Door delivery' : ' · Self collect'}</td></tr>
            <tr><td className="py-0.5 text-slate-500">Payment</td><td className="text-right">{s.payment_mode}{s.payment_mode === 'COD' ? ` (collect ${inr(s.cod_amount)})` : ''}</td></tr>
          </tbody>
        </table>
        <div className="rounded-lg border-2 border-dashed border-slate-300 p-3">
          <div className="flex justify-between text-base font-bold">
            <span>{s.invoice_finalized ? 'Invoice value' : 'Estimated invoice value'}</span>
            <span>{est > 0 ? inr(est) : 'To be confirmed'}</span>
          </div>
          {paid > 0 && <div className="flex justify-between text-sm"><span>Received</span><span>{inr(paid)}</span></div>}
          {!s.invoice_finalized && <p className="mt-1 text-xs text-slate-500">Estimate only — the final amount is confirmed after weighing and shown on the tax invoice.</p>}
        </div>
        <p className="mt-4 text-center text-[11px] text-slate-400">Track at {window.location.origin}/track?awb={s.awb_number} · This is not a tax invoice.</p>
      </div>
  )
}

/** "Pay online" strip on the invoice: Razorpay link + QR code, shown while a link is open and money is due. */
function PayOnline({ url, amount }: { url: string; amount: number }) {
  const [qr, setQr] = useState('')
  useEffect(() => { QRCode.toDataURL(url, { margin: 1, width: 220, errorCorrectionLevel: 'M' }).then(setQr).catch(() => setQr('')) }, [url])
  return (
    <div className="mt-5 flex items-center gap-4 rounded-lg border border-slate-300 p-3" style={{ breakInside: 'avoid' }}>
      {qr && <img src={qr} alt="Scan to pay" className="h-24 w-24 shrink-0" />}
      <div className="min-w-0 text-[13px]">
        <div className="font-bold">Pay online · {inr(amount)}</div>
        <div className="text-slate-600">Scan the QR code or open the link to pay by UPI, card or net banking (secured by Razorpay).</div>
        <a href={url} target="_blank" rel="noreferrer" className="mt-1 block break-all font-mono font-semibold text-ink underline">{url}</a>
      </div>
    </div>
  )
}