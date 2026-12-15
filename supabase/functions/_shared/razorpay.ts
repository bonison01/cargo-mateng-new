// /home/claude/merge/supabase/functions/_shared/razorpay.ts
// Shared by the razorpay-link and razorpay-webhook Edge Functions. Runs on Supabase (Deno), never in the browser.
// Secrets (set with `supabase secrets set …`): RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.45.4'

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

export const env = (k: string) => {
  const v = Deno.env.get(k)
  if (!v) throw new Error(`Missing secret ${k}. Set it with: supabase secrets set ${k}=…`)
  return v
}

/** Supabase client with full access (service key). Only used after the caller has been checked. */
export const adminClient = (): SupabaseClient =>
  createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })

/** Call the Razorpay REST API with the account's key id + secret. */
export async function rzp<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: 'Basic ' + btoa(`${env('RAZORPAY_KEY_ID')}:${env('RAZORPAY_KEY_SECRET')}`),
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = (data as { error?: { description?: string } })?.error?.description ?? `Razorpay error ${res.status}`
    throw new Error(msg)
  }
  return data as T
}

/** HMAC-SHA256 hex of the raw webhook body, compared with the X-Razorpay-Signature header. */
export async function validSignature(rawBody: string, signature: string | null, secret: string) {
  if (!signature) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)))
  const hex = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('')
  if (hex.length !== signature.length) return false
  let diff = 0
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ signature.charCodeAt(i) // constant-time compare
  return diff === 0
}

const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)

export interface PaidInfo { paymentId: string; amountPaise: number; method?: string | null; at?: number | null }

/**
 * A payment link was paid: add a normal payment row (the booking turns Paid and Cash Flow gets the entry
 * through the existing triggers) and mark the link paid. Safe to call more than once for the same payment.
 */
export async function recordLinkPayment(db: SupabaseClient, linkId: string, shipmentId: string | null, p: PaidInfo, status = 'paid', via: 'link' | 'qr' = 'link') {
  const { data: link } = await db.from('payment_links').select('id, shipment_id, short_url, razorpay_link_id, razorpay_qr_id')
    .eq(via === 'qr' ? 'razorpay_qr_id' : 'razorpay_link_id', linkId).maybeSingle()
  const sid = link?.shipment_id ?? shipmentId
  if (!sid) throw new Error(`No booking found for payment link ${linkId}`)
  const amount = Math.round(p.amountPaise) / 100
  const paidOn = p.at ? new Date(p.at * 1000 + 5.5 * 3600e3).toISOString().slice(0, 10) : todayIST()

  const { error } = await db.from('payments').insert({
    shipment_id: sid, amount, method: 'Razorpay', reference: p.paymentId, paid_on: paidOn,
    notes: `Paid online via Razorpay ${via === 'qr' ? 'UPI QR' : 'payment link'}${p.method ? ` (${p.method})` : ''}`,
  })
  const duplicate = error && (error.code === '23505' || /duplicate key/i.test(error.message))
  if (error && !duplicate) throw new Error(error.message)

  if (link) {
    await db.from('payment_links').update({
      status, amount_paid: amount, razorpay_payment_id: p.paymentId, paid_at: new Date((p.at ?? Date.now() / 1000) * 1000).toISOString(),
      ...(status === 'paid' && link.razorpay_qr_id ? { qr_status: 'closed' } : {}),
      updated_at: new Date().toISOString(),
    }).eq('id', link.id)
    // paid one way: switch the other way off so the customer cannot pay twice
    if (status === 'paid') {
      if (via === 'qr') await rzp(`/payment_links/${link.razorpay_link_id}/cancel`, 'POST').catch(() => null)
      else if (link.razorpay_qr_id) await rzp(`/payments/qr_codes/${link.razorpay_qr_id}/close`, 'POST').catch(() => null)
    }
  }
  return { recorded: !duplicate, shipmentId: sid, amount }
}

export interface RzpQr { id: string; image_url: string; status: string }

/** A single-use UPI QR for a fixed amount. Any UPI app can scan it. */
export const createUpiQr = (o: { name: string; amountPaise: number; description: string; notes: Record<string, string> }) =>
  rzp<RzpQr>('/payments/qr_codes', 'POST', {
    type: 'upi_qr', name: o.name.slice(0, 40) || 'Payment', usage: 'single_use', fixed_amount: true,
    payment_amount: o.amountPaise, description: o.description.slice(0, 255), notes: o.notes,
  })

/** Records an Edge Function failure in Activity Log → Errors. Never throws. */
export async function logEdgeError(fn: string, e: unknown, context: Record<string, unknown> = {}) {
  try {
    const err = e instanceof Error ? e : new Error(String(e))
    await adminClient().rpc('report_error', {
      p_source: 'edge', p_level: 'error', p_message: `${fn}: ${err.message}`.slice(0, 500),
      p_detail: err.stack ?? null, p_context: { function: fn, ...context },
    })
  } catch { /* logging must never break the function */ }
}