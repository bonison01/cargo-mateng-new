// /home/claude/cargoflow/src/pages/public/PayPage.tsx
// Public page a customer opens from a shared link (matenghub.com/pay/<id>): the amount due and Razorpay's UPI QR.
// Scan it with GPay, PhonePe, Paytm, BHIM or any UPI app, or tap "Pay online" for card / net banking.
// Also links the invoice (PDF) and lets a customer on the same phone save the QR to scan it from the gallery.
// When this link is shared on WhatsApp, middleware.ts gives WhatsApp the QR picture as the preview.
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CheckCircle2, Download, ExternalLink, FileText, Loader2, QrCode, Smartphone } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { fmtDate, inr } from '../../lib/charges'

type Info = {
  amount: number; amount_paid: number; status: string; paid_at: string | null; short_url: string | null; qr_image_url: string | null
  customer: string; awb: string; invoice: string | null; company: string; replaced: boolean
}

export default function PayPage() {
  const { id } = useParams()
  const [info, setInfo] = useState<Info | null | undefined>(undefined)
  const [invoiceToken, setInvoiceToken] = useState<string | null>(null)

  useEffect(() => {
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) { setInfo(null); return }
    let stop = false
    const load = () => supabase.rpc('pay_page', { p_id: id }).then(({ data }) => { if (!stop) setInfo((data as Info | null) ?? null) })
    load()
    // invoice link (only for a final invoice); the function may be missing on older databases: then no link
    supabase.rpc('pay_page_invoice', { p_id: id }).then(({ data }) => { if (!stop) setInvoiceToken((data as string | null) ?? null) })
    const t = setInterval(load, 8000) // turns to "Paid" by itself once the payment arrives
    return () => { stop = true; clearInterval(t) }
  }, [id])

  useEffect(() => {
    if (!info) return
    const due = Math.max(0, Number(info.amount) - Number(info.amount_paid ?? 0))
    document.title = info.status === 'paid' ? `Paid · AWB ${info.awb}` : `Pay ${inr(due)} · AWB ${info.awb} · ${info.company}`
  }, [info])

  if (info === undefined) return <div className="flex justify-center py-24"><Loader2 className="animate-spin text-slate-400" /></div>
  if (!info) return (
    <Shell><h1 className="text-xl font-bold">Payment page not found</h1><p className="mt-2 text-slate-500">Please check the link you received, or contact us.</p></Shell>
  )

  const due = Math.max(0, Number(info.amount) - Number(info.amount_paid ?? 0))
  const paid = info.status === 'paid'
  const open = info.status === 'created' || info.status === 'partially_paid'
  const invoiceBtn = invoiceToken && (
    <Link to={`/invoice/${invoiceToken}`} className="btn-ghost w-full justify-center"><FileText size={16} /> View invoice (PDF)</Link>
  )

  return (
    <Shell>
      <div className="text-sm text-slate-500">{info.company}</div>
      <div className="mt-1 text-xs text-slate-400">AWB <span className="font-mono">{info.awb}</span>{info.invoice && <> · Invoice {info.invoice}</>}</div>

      {paid ? (
        <div className="mt-6 flex flex-col items-center">
          <CheckCircle2 size={56} className="text-emerald-600" />
          <h1 className="mt-3 text-2xl font-bold">Paid {inr(info.amount_paid || info.amount)}</h1>
          <p className="mt-1 text-slate-500">Thank you{info.customer && `, ${info.customer}`}! {info.paid_at && `Received on ${fmtDate(info.paid_at)}.`}</p>
          <div className="mt-6 grid w-full gap-2">
            {invoiceBtn}
            <Link to={`/track?awb=${info.awb}`} className="btn-ghost w-full justify-center">Track your shipment</Link>
          </div>
        </div>
      ) : !open ? (
        <div className="mt-6">
          <h1 className="text-xl font-bold">This payment link is no longer active</h1>
          <p className="mt-2 text-slate-500">{info.replaced ? 'A newer payment link was sent for this shipment. Please use the latest one.' : 'Please contact us for a new payment link.'}</p>
          <Link to={`/track?awb=${info.awb}`} className="btn-ghost mt-6">Track your shipment</Link>
        </div>
      ) : (
        <>
          <h1 className="mt-4 text-3xl font-extrabold">Pay {inr(due)}</h1>
          {info.customer && <p className="mt-1 text-slate-500">Hi {info.customer}, scan the QR below with any UPI app.</p>}

          {info.qr_image_url ? (
            <>
              <img src={info.qr_image_url} alt="UPI QR code" className="mx-auto mt-5 w-full max-w-[22rem] rounded-xl" />
              {/* cross-site images can't be force-downloaded: open it so the customer can long-press → Save */}
              <a href={info.qr_image_url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-brand-700 hover:underline">
                <Download size={13} /> Open QR image to save it
              </a>
            </>
          ) : (
            <div className="mt-6 rounded-xl border border-dashed p-6 text-sm text-slate-500"><QrCode className="mx-auto mb-2" />QR not available. Use the button below to pay.</div>
          )}

          <div className="mt-4 flex items-center justify-center gap-1.5 text-sm text-slate-500"><Smartphone size={15} /> GPay · PhonePe · Paytm · BHIM · any UPI app</div>
          <p className="mx-auto mt-1 max-w-xs text-xs text-slate-400">On this phone? Save a screenshot of the QR, then open your UPI app and choose "Scan from gallery". Or pay below.</p>

          <div className="mt-5 grid gap-2">
            {info.short_url && (
              <a href={info.short_url} className="btn-primary w-full justify-center">Pay online (UPI, card, net banking) <ExternalLink size={15} /></a>
            )}
            {invoiceBtn}
          </div>
          <p className="mt-4 text-xs text-slate-400">Payments are processed securely by Razorpay. This page updates by itself once you have paid.</p>
        </>
      )}
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-md px-4 py-10 text-center"><div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">{children}</div></div>
}