// /home/claude/cargoflow/src/components/PayLinkSection.tsx
// "Pay online" block: create a Razorpay payment link for the balance due, share it (copy, WhatsApp,
// Razorpay SMS / email), check whether it was paid, or cancel it. Used inside the Payment drawer and
// on the invoice page. When the customer pays, the webhook records the payment and the booking turns Paid.
// The message (Copy message / WhatsApp / Share) puts the payment link on its own line between dividers, then the
// scan-to-pay QR page and, when there is one, the invoice PDF link.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Ban, Check, Copy, ExternalLink, Link2, Loader2, MessageCircle, QrCode, RefreshCw, Share2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate, inr } from '../lib/charges'
import type { Shipment } from '../lib/types'
import {
  LINK_LABEL, LINK_OPEN, addUpiQr, cancelPayLink, createPayLink, latestPayLink, refreshPayLink, waNumber, type PayLink,
} from '../lib/payLinks'

export type PayLinkShipment = Pick<Shipment, 'id' | 'awb_number' | 'invoice_number' | 'invoice_finalized' | 'status' | 'payment_mode'> &
  Partial<Pick<Shipment, 'sender_name' | 'sender_phone' | 'sender_email' | 'receiver_name' | 'receiver_phone' | 'receiver_email' | 'billing_name' | 'billing_phone' | 'billing_email'>>

const STATUS_TONE: Record<PayLink['status'], string> = {
  created: 'bg-amber-50 text-amber-800 ring-amber-200',
  partially_paid: 'bg-amber-50 text-amber-800 ring-amber-200',
  paid: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  cancelled: 'bg-slate-100 text-slate-600 ring-slate-200',
  expired: 'bg-slate-100 text-slate-600 ring-slate-200',
}

let companyName: string | null = null

/** The customer message: short, with the pay link in bold first (WhatsApp shows *text* in bold). */
export function payMessage(o: { company: string; name: string; awb: string; invoice?: string | null; amount: number; payUrl: string; qrPage?: string | null; invoiceUrl?: string | null }) {
  return [
    `Hi ${o.name?.trim() || 'there'},`,
    `${o.company} · ${o.invoice ? ` · ${o.invoice}` : ''}`,
    `*Amount due: ${inr(o.amount)}*`,
    '',
    o.qrPage ? `UPI QR: ${o.qrPage}` : null,
    o.invoiceUrl ? `Invoice: ${o.invoiceUrl}` : null,
    '',
    'Thank you!',
  ].filter((x) => x !== null).join('\n')
}

/** Customer's invoice page (no sign-in): /invoice/<shipments.public_token>. */
export const publicInvoiceUrl = (token: string) => `${window.location.origin}/invoice/${token}`

/** invoiceUrl: override the invoice link; by default it is the booking's public invoice page. */
export default function PayLinkSection({ s, balance, onPaid, invoiceUrl = null }: { s: PayLinkShipment; balance: number; onPaid?: () => void; invoiceUrl?: string | null }) {
  const { hasJob } = useAuth()
  const canSend = hasJob('admin', 'accounts', 'booking', 'quick_booking')

  const [link, setLink] = useState<PayLink | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState<'' | 'create' | 'check' | 'cancel' | 'qr'>('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [copied, setCopied] = useState(false)
  const [msgCopied, setMsgCopied] = useState(false)
  const [token, setToken] = useState<string | null>(null) // public invoice link (finalized invoices only)
  const [sharing, setSharing] = useState(false)
  const [company, setCompany] = useState(companyName ?? '')

  // who pays: billing party → receiver for To Pay → sender (same rule as the Edge Function)
  const toPay = s.payment_mode === 'To Pay'
  const payer = {
    name: s.billing_name || (toPay ? s.receiver_name : s.sender_name) || '',
    phone: s.billing_phone || (toPay ? s.receiver_phone : s.sender_phone) || '',
    email: s.billing_email || (toPay ? s.receiver_email : s.sender_email) || '',
  }
  const [sms, setSms] = useState(!!payer.phone)
  const [email, setEmail] = useState(!!payer.email)

  const paidRef = useRef(onPaid)
  paidRef.current = onPaid
  const prev = useRef<PayLink['status'] | null>(null)
  const apply = useCallback((l: PayLink | null) => {
    setLink(l)
    if (l && prev.current && prev.current !== l.status && (l.status === 'paid' || l.status === 'partially_paid')) paidRef.current?.()
    prev.current = l?.status ?? null
  }, [])

  useEffect(() => {
    latestPayLink(s.id).then((l) => { apply(l); setLoaded(true) })
    if (!companyName) supabase.from('company_settings').select('company_name').eq('id', 1).maybeSingle()
      .then(({ data }) => { companyName = (data as { company_name: string } | null)?.company_name ?? ''; setCompany(companyName) })
  }, [s.id, apply])
  useEffect(() => {
    if (!s.invoice_finalized) { setToken(null); return }
    supabase.from('shipments').select('public_token').eq('id', s.id).maybeSingle()
      .then(({ data }) => setToken((data as { public_token?: string } | null)?.public_token ?? null))
  }, [s.id, s.invoice_finalized])

  // While a link is open, watch for the webhook to mark it paid (database only, no Razorpay call).
  const open = LINK_OPEN(link)
  useEffect(() => {
    if (!open) return
    const t = setInterval(() => latestPayLink(s.id).then(apply), 6000)
    return () => clearInterval(t)
  }, [open, s.id, apply])

  const run = async (kind: typeof busy, fn: () => Promise<void>) => {
    setBusy(kind); setError(''); setNote('')
    try { await fn() } catch (e) { setError((e as Error).message) }
    setBusy('')
  }
  const create = () => run('create', async () => {
    const r = await createPayLink(s.id, { sms: sms && !!payer.phone, email: email && !!payer.email })
    apply(r.link)
    if (r.qr_error) setError(r.qr_error + ' The payment link works; only the UPI QR is missing.')
    setNote(r.reused ? 'The link already sent for this amount is still open, so it was kept.' : (sms || email) ? 'Link created. Razorpay is sending it to the customer.' : 'Link created. Share it below.')
  })
  const makeQr = () => run('qr', async () => {
    const r = await addUpiQr(s.id)
    apply(r.link)
    if (r.qr_error) throw new Error(r.qr_error)
    if (!r.link?.qr_image_url) throw new Error('No UPI QR came back. The razorpay-link function on Supabase is an older version: deploy it again (npx supabase functions deploy razorpay-link), then try again.')
    setNote('UPI QR ready.')
  })
  const check = () => run('check', async () => {
    const r = await refreshPayLink(s.id)
    apply(r.link)
    if (r.recorded) { setNote('Payment found and recorded.'); onPaid?.() }
    else setNote(r.link?.status === 'paid' ? 'Already paid and recorded.' : 'No payment yet.')
  })
  const cancel = () => {
    if (!confirm('Cancel this payment link? The customer will not be able to pay with it any more.')) return
    run('cancel', async () => { await cancelPayLink(s.id); apply(await latestPayLink(s.id)); setNote('Link cancelled.') })
  }
  const copy = async () => {
    if (!link) return
    await navigator.clipboard?.writeText(link.short_url)
    setCopied(true); setTimeout(() => setCopied(false), 1500)
  }
  const hasQr = !!link?.qr_image_url && link?.qr_status !== 'closed'
  const invUrl = invoiceUrl ?? (token ? publicInvoiceUrl(token) : null)
  const msg = link ? payMessage({
    company: company || 'Mateng', name: link.customer_name || payer.name, awb: s.awb_number, invoice: s.invoice_number,
    amount: link.amount - Number(link.amount_paid ?? 0) || link.amount, payUrl: link.short_url,
    qrPage: hasQr ? `${window.location.origin}/pay/${link.id}` : null, invoiceUrl: invUrl,
  }) : ''
  const copyMsg = async () => {
    await navigator.clipboard?.writeText(msg)
    setMsgCopied(true); setNote('Message copied: paste it in WhatsApp, SMS or email.'); setTimeout(() => setMsgCopied(false), 2000)
  }
  // Phones (and Safari): send the QR picture with the whole message as its caption, in one go.
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  const canShareFiles = typeof File !== 'undefined' && !!nav.share && !!nav.canShare?.({ files: [new File([''], 'qr.png', { type: 'image/png' })] })
  const shareWithQr = async () => {
    if (!link) return
    setSharing(true)
    try {
      let files: File[] = []
      if (hasQr) {
        try {
          const blob = await (await fetch(link.qr_image_url!)).blob()
          files = [new File([blob], `UPI-QR-${s.awb_number}.${blob.type.includes('jpeg') ? 'jpg' : 'png'}`, { type: blob.type || 'image/png' })]
        } catch { /* image not downloadable here: share the text only */ }
      }
      const data: ShareData = files.length && nav.canShare?.({ files, text: msg }) ? { files, text: msg } : { text: msg }
      await nav.share(data)
      if (!files.length && hasQr) setNote('Shared the message. The QR picture could not be attached on this device; the QR page link is in the message.')
    } catch { /* cancelled */ }
    setSharing(false)
  }
  const wa = waNumber(link?.customer_phone || payer.phone)

  // ── what can be done now ──
  const finalReason =
    !s.invoice_finalized ? 'Finalize the invoice (Weigh & finalize) before sending a payment link.'
    : s.status === 'Cancelled' ? 'This booking is cancelled.'
    : !(balance > 0) ? '' : null
  const amountChanged = open && Math.abs(Number(link!.amount) - Number(link!.amount_paid ?? 0) - balance) > 0.009 && balance > 0

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <div className="label mb-0 flex items-center gap-1.5"><Link2 size={14} /> Pay online (Razorpay)</div>
        {link && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${STATUS_TONE[link.status]}`}>{LINK_LABEL[link.status]}</span>}
      </div>

      {!loaded ? <div className="flex items-center gap-2 text-sm text-slate-400"><Loader2 size={14} className="animate-spin" /> Loading…</div> : (
        <div className="space-y-3 rounded-xl border p-3">
          {/* current link */}
          {link && (link.status !== 'cancelled' && link.status !== 'expired' || !(balance > 0)) && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-500">{link.status === 'paid' ? 'Paid' : 'Link for'}</span>
                <span className="font-semibold">{inr(link.status === 'paid' ? link.amount_paid : link.amount)}</span>
              </div>
              {link.status === 'paid' ? (
                <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                  <Check size={13} className="-mt-0.5 mr-1 inline" />Paid {link.paid_at ? `on ${fmtDate(link.paid_at)}` : ''}{link.razorpay_payment_id && <> · <span className="font-mono">{link.razorpay_payment_id}</span></>}. Recorded as a payment; the booking shows as paid.
                </p>
              ) : open && (
                <>
                  <div className="flex items-center gap-1 rounded-lg bg-slate-50 p-1 pl-3 ring-1 ring-slate-200">
                    <a href={link.short_url} target="_blank" rel="noreferrer" className="flex-1 truncate font-mono text-[13px] text-indigo-700 hover:underline">{link.short_url}</a>
                    <button className="btn-ghost h-8 px-2" onClick={copy} title="Copy link">{copied ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}</button>
                    <a className="btn-ghost h-8 px-2" href={link.short_url} target="_blank" rel="noreferrer" title="Open"><ExternalLink size={15} /></a>
                  </div>
                  {link.qr_image_url && link.qr_status !== 'closed'
                    ? <UpiQr image={link.qr_image_url} page={`${window.location.origin}/pay/${link.id}`} url={link.short_url} awb={s.awb_number} amount={link.amount - Number(link.amount_paid ?? 0) || link.amount} />
                    : (
                      <div className="rounded-lg border border-dashed border-slate-300 p-3 text-center">
                        <div className="text-sm font-medium text-ink">No UPI QR on this link yet</div>
                        <p className="mt-0.5 text-xs text-slate-500">Make Razorpay's UPI QR so the customer can scan it in GPay, PhonePe, Paytm or BHIM and pay directly.</p>
                        <button type="button" className="btn-primary mt-2 h-9 text-sm" disabled={!!busy} onClick={makeQr}>
                          {busy === 'qr' ? <Loader2 size={15} className="animate-spin" /> : <QrCode size={15} />} Create UPI QR
                        </button>
                      </div>
                    )}
                  {/* send to the customer */}
                  <div className="space-y-2 rounded-xl bg-indigo-50/60 p-2.5 ring-1 ring-indigo-100">
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={copyMsg}
                        className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-bold text-white shadow-sm transition ${msgCopied ? 'bg-emerald-600' : 'bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800'}`}>
                        {msgCopied ? <Check size={17} strokeWidth={3} /> : <Copy size={17} strokeWidth={2.5} />} {msgCopied ? 'Copied!' : 'Copy message'}
                      </button>
                      <a href={wa ? `https://wa.me/${wa}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer"
                        className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700">
                        <MessageCircle size={17} strokeWidth={2.5} /> WhatsApp
                      </a>
                    </div>
                    {canShareFiles && (
                      <button onClick={shareWithQr} disabled={sharing}
                        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50">
                        {sharing ? <Loader2 size={16} className="animate-spin" /> : <Share2 size={16} />} {hasQr ? 'Share QR + message' : 'Share message'}
                      </button>
                    )}
                    {/* what the customer will get */}
                    <details className="group text-xs">
                      <summary className="cursor-pointer select-none text-indigo-700 hover:underline">Preview the message</summary>
                      <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-white p-3 font-sans text-[12.5px] leading-relaxed text-slate-700 ring-1 ring-slate-200">
                        {msg.split('\n').map((l, i) => {
                          const at = l.indexOf('http')
                          const plain = (t: string) => t.replace(/\*/g, '')
                          if (at >= 0) {
                            const isPay = l.includes(link.short_url)
                            return <div key={i}><span className={isPay ? 'font-bold text-ink' : 'text-slate-500'}>{plain(l.slice(0, at))}</span><span className={`break-all font-mono ${isPay ? 'font-bold text-indigo-700' : 'text-indigo-600'}`}>{l.slice(at)}</span></div>
                          }
                          return <div key={i} className={l.startsWith('*') ? 'font-semibold text-ink' : ''}>{plain(l) || '\u00a0'}</div>
                        })}
                      </pre>
                    </details>
                  </div>
                  <p className="text-xs text-slate-500">
                    Sent {fmtDate(link.created_at)} to {link.customer_name || '—'}
                    {(link.notify_sms || link.notify_email) && ` · Razorpay ${[link.notify_sms && 'SMS', link.notify_email && 'email'].filter(Boolean).join(' + ')}`}
                    {Number(link.amount_paid) > 0 && ` · ${inr(link.amount_paid)} received`}
                  </p>
                </>
              )}
            </div>
          )}

          {amountChanged && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">The balance is now {inr(balance)}, different from this link. Send a new link; the old one will be cancelled.</p>}

          {/* create / resend */}
          {canSend && finalReason === null && (!open || amountChanged) && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <label className={`flex items-center gap-2 ${payer.phone ? '' : 'opacity-50'}`}><input type="checkbox" disabled={!payer.phone} checked={sms && !!payer.phone} onChange={(e) => setSms(e.target.checked)} /> SMS {payer.phone && <span className="text-slate-400">{payer.phone}</span>}</label>
                <label className={`flex items-center gap-2 ${payer.email ? '' : 'opacity-50'}`}><input type="checkbox" disabled={!payer.email} checked={email && !!payer.email} onChange={(e) => setEmail(e.target.checked)} /> Email {payer.email ? <span className="truncate text-slate-400">{payer.email}</span> : <span className="text-slate-400">(no email)</span>}</label>
              </div>
              <button className="btn-primary w-full" disabled={!!busy} onClick={create}>
                {busy === 'create' ? <Loader2 size={16} className="animate-spin" /> : <Link2 size={16} />}
                {link && open ? 'Send new link' : 'Create payment link'} for {inr(balance)}
              </button>
              <p className="text-[11px] text-slate-400">Customer pays by UPI, card or net banking. Once paid, it is recorded here and the booking turns Paid.</p>
            </div>
          )}
          {finalReason && <p className="text-xs text-slate-500">{finalReason}</p>}
          {finalReason === '' && !link && <p className="text-xs text-slate-500">Nothing is due, so no link is needed.</p>}
          {!canSend && finalReason === null && !open && <p className="text-xs text-slate-500">Accounts or booking staff can send a payment link.</p>}

          {/* check / cancel */}
          {link && (open || link.status === 'paid') && (
            <div className="flex gap-2 border-t pt-3">
              <button className="btn-ghost h-8 flex-1 text-sm" disabled={!!busy} onClick={check}>
                <RefreshCw size={14} className={busy === 'check' ? 'animate-spin' : ''} /> Check payment
              </button>
              {open && canSend && <button className="btn-ghost h-8 text-sm text-rose-600" disabled={!!busy} onClick={cancel}><Ban size={14} /> Cancel link</button>}
            </div>
          )}
          {note && <p className="text-xs text-emerald-700">{note}</p>}
          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
        </div>
      )}
    </div>
  )
}

/** Razorpay's own UPI QR (single use, fixed amount): any UPI app scans it and pays directly. */
function UpiQr({ image, page, url, awb, amount }: { image: string; page: string; url: string; awb: string; amount: number }) {
  const [copied, setCopied] = useState(false)
  const [big, setBig] = useState(false)
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  // shares OUR page (matenghub.com/pay/…) that shows this QR big, with a "Pay online" button
  const share = async () => {
    const data: ShareData = { title: `Payment for AWB ${awb}`, text: `Pay ${inr(amount)} for AWB ${awb}. Scan the UPI QR here:`, url: page }
    if (nav.share) { try { await nav.share(data); return } catch { return /* cancelled */ } }
    await navigator.clipboard?.writeText(`${data.text} ${page}`); setCopied(true); setTimeout(() => setCopied(false), 1800)
  }
  void url
  return (
    <>
      <div className="rounded-lg bg-white p-3 text-center ring-1 ring-slate-200">
        <div className="flex items-center justify-center gap-1 text-sm font-semibold text-ink"><QrCode size={15} /> UPI QR · {inr(amount)}</div>
        <button type="button" onClick={() => setBig(true)} title="Show large for the customer to scan" className="mx-auto my-2 block">
          <img src={image} alt="Razorpay UPI QR" className="mx-auto h-auto w-full max-w-[11rem] rounded object-contain" />
        </button>
        <div className="space-y-1.5 text-xs text-slate-500">
          <div>Scan with GPay, PhonePe, Paytm, BHIM or any UPI app. Works once, for this amount only.</div>
          <div className="flex flex-wrap justify-center gap-1.5 pt-0.5">
            <button type="button" className="btn-ghost h-8 px-2 text-xs" onClick={() => setBig(true)}><QrCode size={14} /> Show large</button>
            <a className="btn-ghost h-8 px-2 text-xs" href={page} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Open QR page</a>
            <button type="button" className="btn-ghost h-8 px-2 text-xs" onClick={share}>{copied ? <Check size={14} className="text-emerald-600" /> : <Share2 size={14} />} {copied ? 'Link copied' : 'Share QR page'}</button>
            <a className="btn-ghost h-8 px-2 text-xs" href={`https://wa.me/?text=${encodeURIComponent(`Pay ${inr(amount)} for AWB ${awb}. Scan the UPI QR here: ${page}`)}`} target="_blank" rel="noreferrer"><MessageCircle size={14} className="text-emerald-600" /> WhatsApp QR</a>
          </div>
        </div>
      </div>
      {big && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/70 p-4" onClick={() => setBig(false)}>
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 text-center" onClick={(e) => e.stopPropagation()}>
            <div className="text-sm text-slate-500">AWB <span className="font-mono">{awb}</span></div>
            <div className="text-2xl font-bold">Pay {inr(amount)}</div>
            <img src={image} alt="Razorpay UPI QR" className="mx-auto my-3 max-h-[75vh] w-full object-contain" />
            <div className="text-sm text-slate-500">Scan with any UPI app</div>
            <button className="btn-primary mt-4 w-full" onClick={() => setBig(false)}>Done</button>
          </div>
        </div>
      )}
    </>
  )
}