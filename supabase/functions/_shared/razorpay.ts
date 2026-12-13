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
export async function recordLinkPayment(db: SupabaseClient, linkId: string, shipmentId: string | null, p: PaidInfo, status = 'paid') {
  const { data: link } = await db.from('payment_links').select('id, shipment_id, short_url').eq('razorpay_link_id', linkId).maybeSingle()
  const sid = link?.shipment_id ?? shipmentId
  if (!sid) throw new Error(`No booking found for payment link ${linkId}`)
  const amount = Math.round(p.amountPaise) / 100
  const paidOn = p.at ? new Date(p.at * 1000 + 5.5 * 3600e3).toISOString().slice(0, 10) : todayIST()

  const { error } = await db.from('payments').insert({
    shipment_id: sid, amount, method: 'Razorpay', reference: p.paymentId, paid_on: paidOn,
    notes: `Paid online via Razorpay payment link${p.method ? ` (${p.method})` : ''}`,
  })
  const duplicate = error && (error.code === '23505' || /duplicate key/i.test(error.message))
  if (error && !duplicate) throw new Error(error.message)

  if (link) {
    await db.from('payment_links').update({
      status, amount_paid: amount, razorpay_payment_id: p.paymentId, paid_at: new Date((p.at ?? Date.now() / 1000) * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    }).eq('id', link.id)
  }
  return { recorded: !duplicate, shipmentId: sid, amount }
}