// /home/claude/merge/supabase/functions/razorpay-webhook/index.ts
// Razorpay calls this when a payment link is paid (or cancelled / expired).
// Deploy WITHOUT JWT check (Razorpay has no Supabase login):  supabase functions deploy razorpay-webhook --no-verify-jwt
// Security comes from the X-Razorpay-Signature header, checked against RAZORPAY_WEBHOOK_SECRET.
import { adminClient, env, recordLinkPayment, validSignature } from '../_shared/razorpay.ts'

const ok = (msg: string) => new Response(msg, { status: 200 })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const raw = await req.text() // the signature is over the exact raw body
  if (!(await validSignature(raw, req.headers.get('x-razorpay-signature'), env('RAZORPAY_WEBHOOK_SECRET')))) {
    return new Response('Invalid signature', { status: 400 })
  }

  let evt: {
    event: string
    payload?: {
      payment_link?: { entity?: { id: string; status: string; notes?: Record<string, string> } }
      payment?: { entity?: { id: string; amount: number; method?: string; status?: string; created_at?: number } }
    }
  }
  try { evt = JSON.parse(raw) } catch { return new Response('Bad JSON', { status: 400 }) }

  const link = evt.payload?.payment_link?.entity
  const pay = evt.payload?.payment?.entity
  if (!link) return ok('ignored') // not a payment-link event
  const db = adminClient()

  try {
    if (evt.event === 'payment_link.paid' || evt.event === 'payment_link.partially_paid') {
      if (!pay) return ok('no payment in event')
      const out = await recordLinkPayment(db, link.id, link.notes?.shipment_id ?? null,
        { paymentId: pay.id, amountPaise: pay.amount, method: pay.method, at: pay.created_at },
        evt.event === 'payment_link.paid' ? 'paid' : 'partially_paid')
      return ok(out.recorded ? 'recorded' : 'already recorded')
    }
    if (evt.event === 'payment_link.cancelled' || evt.event === 'payment_link.expired') {
      await db.from('payment_links').update({ status: evt.event === 'payment_link.cancelled' ? 'cancelled' : 'expired', updated_at: new Date().toISOString() })
        .eq('razorpay_link_id', link.id).neq('status', 'paid')
      return ok('updated')
    }
    return ok('ignored')
  } catch (e) {
    // 500 makes Razorpay retry later (the payment is recorded at most once).
    console.error('razorpay-webhook', evt.event, (e as Error).message)
    return new Response('Error: ' + (e as Error).message, { status: 500 })
  }
})