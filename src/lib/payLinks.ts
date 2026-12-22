// /home/claude/cargoflow/src/lib/payLinks.ts
// Razorpay payment links. The browser never talks to Razorpay: it calls the `razorpay-link`
// Edge Function, which holds the Razorpay keys. Payments arrive through the `razorpay-webhook`
// function and are saved as normal payments, so the booking turns Paid on its own.
import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { inr } from './charges'

export type PayLinkStatus = 'created' | 'partially_paid' | 'paid' | 'cancelled' | 'expired'
export interface PayLink {
  id: string
  shipment_id: string
  razorpay_link_id: string
  short_url: string
  amount: number
  status: PayLinkStatus
  customer_name: string | null
  customer_phone: string | null
  customer_email: string | null
  notify_sms: boolean
  notify_email: boolean
  amount_paid: number
  razorpay_payment_id: string | null
  paid_at: string | null
  created_at: string
  /** Razorpay UPI QR made with the link (any UPI app scans it). Null if QR codes are not enabled on the account. */
  razorpay_qr_id?: string | null
  qr_image_url?: string | null
  qr_status?: string | null
}

export const LINK_OPEN = (l?: PayLink | null): boolean => !!l && (l.status === 'created' || l.status === 'partially_paid')

export const LINK_LABEL: Record<PayLinkStatus, string> = {
  created: 'Link sent, not paid yet',
  partially_paid: 'Part paid online',
  paid: 'Paid online',
  cancelled: 'Link cancelled',
  expired: 'Link expired',
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('razorpay-link', { body })
  if (error) {
    let msg = error.message
    if (error instanceof FunctionsHttpError) {
      try { msg = (await error.context.json()).error ?? msg } catch { /* keep the generic message */ }
    } else if (/Failed to send|fetch/i.test(msg)) {
      msg = 'Could not reach the payment service. Check that the razorpay-link function is deployed.'
    }
    throw new Error(msg)
  }
  return data as T
}

/** Creates a link for the balance due (or returns the open one if the amount is unchanged). */
export const createPayLink = (shipment_id: string, notify: { sms: boolean; email: boolean }) =>
  call<{ link: PayLink; reused: boolean; qr_error?: string | null }>({ action: 'create', shipment_id, notify_sms: notify.sms, notify_email: notify.email })

/** Asks Razorpay for the latest state; records any payment the webhook has not delivered yet. */
export const refreshPayLink = (shipment_id: string) => call<{ link: PayLink | null; recorded?: boolean }>({ action: 'status', shipment_id })

/** Adds Razorpay's UPI QR to the open link (if it has none yet). */
export const addUpiQr = (shipment_id: string) => call<{ link: PayLink; qr_error?: string | null }>({ action: 'qr', shipment_id })

export const cancelPayLink = (shipment_id: string) => call<{ cancelled: number }>({ action: 'cancel', shipment_id })

/** Latest link of one booking (from the database, no call to Razorpay). */
export async function latestPayLink(shipment_id: string): Promise<PayLink | null> {
  const { data } = await supabase.from('latest_payment_link').select('*').eq('shipment_id', shipment_id).maybeSingle()
  return (data as PayLink | null) ?? null
}

/** Latest link of several bookings, keyed by shipment id (bulk invoice printing). */
export async function latestPayLinks(ids: string[]): Promise<Record<string, PayLink>> {
  if (!ids.length) return {}
  const { data } = await supabase.from('latest_payment_link').select('*').in('shipment_id', ids)
  return Object.fromEntries(((data as PayLink[]) ?? []).map((l) => [l.shipment_id, l]))
}

/** Customer's QR page (no sign-in): Razorpay's UPI QR big, plus "Pay online". */
export const payPageUrl = (linkId: string) => `${window.location.origin}/pay/${linkId}`

/** Customer's invoice page (no sign-in): /invoice/<shipments.public_token>. */
export const publicInvoiceUrl = (token: string) => `${window.location.origin}/invoice/${token}`

/**
 * The customer message (Copy message, WhatsApp, bulk links, the Shipments copy icon).
 * "Pay here" opens the QR page (/pay/…), which shows the UPI QR, a "Pay online" button and
 * "View invoice (PDF)". WhatsApp shows that page's QR picture as the link preview.
 * (WhatsApp can't turn words like the invoice number into links, so the invoice is reached from that page.)
 * The invoice link (public invoice page, PDF) is always added below, after a blank line.
 */
export function payMessage(o: {
  company?: string; name: string; awb?: string; invoice?: string | null; amount: number; payUrl: string
  qrPage?: string | null
  /** the customer's invoice page (PDF), always shown when there is one */
  invoiceUrl?: string | null
  /** third-party booking: the carrier it goes with (e.g. India Post), shown as "via India Post" */
  carrier?: string | null
  /** sign-off, e.g. "mateng" */
  signature?: string
}) {
  return [
    `Hi ${o.name?.trim() || 'there'},`,
    `Your final invoice for the shipment${o.carrier ? ` via ${o.carrier}` : ''}${o.invoice ? ` (Invoice No. ${o.invoice})` : ''} has been generated.`,
    '',
    `Pay here: ${o.qrPage || o.payUrl}`,
    `Amount due: ${inr(o.amount)}`,
    ...(o.invoiceUrl ? ['', `Invoice: ${o.invoiceUrl}`] : []),
    '',
    '',
    'Thank you!',
    `-${o.signature ?? 'mateng'}`,
  ].join('\n')
}

/** The carrier to show in the message: only for third-party bookings. */
export const msgCarrier = (s: { is_third_party?: boolean | null; third_party_carrier?: string | null }) =>
  s.third_party_carrier?.trim() || (s.is_third_party ? 'carrier' : null)

/** @deprecated use payMessage. Older text for WhatsApp / SMS. */
export function shareText(o: { company: string; name?: string | null; awb: string; invoice?: string | null; amount: number; url: string; qrPage?: string | null }) {
  const amt = `₹${Number(o.amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  return [
    `Hello${o.name ? ` ${o.name}` : ''},`,
    `Your ${o.company} invoice${o.invoice ? ` ${o.invoice}` : ''} for AWB ${o.awb} is ${amt}.`,
    `Pay securely here (UPI, card or net banking): ${o.url}`,
    ...(o.qrPage ? [`Or scan the UPI QR: ${o.qrPage}`] : []),
    'Thank you.',
  ].join('\n')
}

/** Indian mobile for wa.me: 10 digits → 91XXXXXXXXXX. */
export const waNumber = (phone?: string | null) => {
  const d = (phone ?? '').replace(/\D/g, '').slice(-10)
  return d.length === 10 ? `91${d}` : ''
}