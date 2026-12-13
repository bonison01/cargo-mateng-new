// /home/claude/merge/src/components/PayLinkSection.tsx
// "Pay online" block: create a Razorpay payment link for the balance due, share it (copy, WhatsApp,
// Razorpay SMS / email), check whether it was paid, or cancel it. Used inside the Payment drawer and
// on the invoice page. When the customer pays, the webhook records the payment and the booking turns Paid.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Ban, Check, Copy, ExternalLink, Link2, Loader2, MessageCircle, RefreshCw } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate, inr } from '../lib/charges'
import type { Shipment } from '../lib/types'
import {
  LINK_LABEL, LINK_OPEN, cancelPayLink, createPayLink, latestPayLink, refreshPayLink, shareText, waNumber, type PayLink,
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

export default function PayLinkSection({ s, balance, onPaid }: { s: PayLinkShipment; balance: number; onPaid?: () => void }) {
  const { hasJob } = useAuth()
  const canSend = hasJob('admin', 'accounts', 'booking', 'quick_booking')

  const [link, setLink] = useState<PayLink | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState<'' | 'create' | 'check' | 'cancel'>('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [copied, setCopied] = useState(false)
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
    setNote(r.reused ? 'The link already sent for this amount is still open, so it was kept.' : (sms || email) ? 'Link created. Razorpay is sending it to the customer.' : 'Link created. Share it below.')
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
  const msg = link ? shareText({ company: company || 'Mateng', name: link.customer_name || payer.name, awb: s.awb_number, invoice: s.invoice_number, amount: link.amount - Number(link.amount_paid ?? 0) || link.amount, url: link.short_url }) : ''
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
                  <div className="flex flex-wrap gap-2">
                    <a className={`btn-ghost h-9 text-sm ${wa ? '' : 'pointer-events-none opacity-50'}`} href={wa ? `https://wa.me/${wa}?text=${encodeURIComponent(msg)}` : undefined} target="_blank" rel="noreferrer">
                      <MessageCircle size={15} className="text-emerald-600" /> WhatsApp
                    </a>
                    <button className="btn-ghost h-9 text-sm" onClick={() => navigator.clipboard?.writeText(msg).then(() => setNote('Message with the link copied.'))}><Copy size={15} /> Copy message</button>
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