// /home/claude/merge/supabase/functions/razorpay-link/index.ts
// Staff-only: create / check / cancel the Razorpay payment link for a booking's balance due.
// Called from the app with the signed-in user's token:  supabase.functions.invoke('razorpay-link', { body: { action, shipment_id, … } })
//   action "create": new link for the balance due (reuses an open link for the same amount; cancels older ones)
//   action "status": asks Razorpay; if it was paid, records the payment (backup for a missed webhook)
//   action "cancel": cancels the open link
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'
import { adminClient, cors, createUpiQr, env, json, logEdgeError, recordLinkPayment, rzp } from '../_shared/razorpay.ts'

const ALLOWED_JOBS = ['admin', 'accounts', 'booking', 'quick_booking']

const SHIP_COLS = 'id, awb_number, invoice_number, invoice_finalized, total_amount, paid_amount, payment_mode, status, billing_name, billing_company, billing_phone, billing_email, sender_name, sender_company, sender_phone, sender_email, receiver_name, receiver_company, receiver_phone, receiver_email'
type Txt = string | null
interface Ship {
  id: string; awb_number: string; invoice_number: Txt; invoice_finalized: boolean; total_amount: number; paid_amount: number | null
  payment_mode: string; status: string; billing_name: Txt; billing_company: Txt; billing_phone: Txt; billing_email: Txt
  sender_name: Txt; sender_company: Txt; sender_phone: Txt; sender_email: Txt; receiver_name: Txt; receiver_company: Txt; receiver_phone: Txt; receiver_email: Txt
}
interface LinkRow { id: string; razorpay_link_id: string; status: string; amount: number; razorpay_qr_id: string | null; qr_status: string | null }

/** Public address of the app, for the "back to our site" step after paying. Optional secret APP_URL. */
const appUrl = () => (Deno.env.get('APP_URL') || 'https://matenghub.com').replace(/\/+$/, '')

interface RzpLink {
  id: string; short_url: string; status: string; amount: number; amount_paid: number
  payments?: { payment_id: string; amount: number; method?: string; status: string; created_at?: number }[] | null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    // ── who is asking: a signed-in, active staff member with booking / accounts access ──
    const auth = req.headers.get('Authorization') ?? ''
    const userDb = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
    const { data: { user } } = await userDb.auth.getUser()
    if (!user) return json({ error: 'Please sign in again.' }, 401)
    const { data: me } = await userDb.from('profiles').select('jobs, status').eq('id', user.id).single()
    if (!me || me.status !== 'active' || !((me.jobs as string[] | null) ?? []).some((j) => ALLOWED_JOBS.includes(j))) {
      return json({ error: 'You do not have access to payment links.' }, 403)
    }

    const { action = 'create', shipment_id, notify_sms = false, notify_email = false } = await req.json()
    if (!shipment_id) return json({ error: 'shipment_id is required' }, 400)

    // The booking must be visible to this user (their own row-level security decides).
    const { data: found, error: sErr } = await userDb.from('shipments').select(SHIP_COLS).eq('id', shipment_id).single()
    if (sErr || !found) return json({ error: 'Booking not found.' }, 404)
    const s = found as unknown as Ship

    const db = adminClient()
    const { data: linkData } = await db.from('payment_links').select('*').eq('shipment_id', s.id).order('created_at', { ascending: false })
    const links = (linkData ?? []) as LinkRow[]
    const open = links.filter((l) => l.status === 'created' || l.status === 'partially_paid')

    // ── check status with Razorpay (and record the payment if it was made) ──
    if (action === 'status') {
      const latest = links[0]
      if (!latest) return json({ link: null })
      const r = await rzp<RzpLink>(`/payment_links/${latest.razorpay_link_id}`)
      let recorded = false
      for (const p of (r.payments ?? []).filter((x) => x.status === 'captured')) {
        const out = await recordLinkPayment(db, r.id, s.id, { paymentId: p.payment_id, amountPaise: p.amount, method: p.method, at: p.created_at }, r.status)
        recorded = recorded || out.recorded
      }
      if (latest.razorpay_qr_id && r.status !== 'paid') {
        const q = await rzp<{ items?: { id: string; amount: number; method?: string; status: string; created_at?: number }[] }>(`/payments/qr_codes/${latest.razorpay_qr_id}/payments`).catch(() => ({ items: [] }))
        for (const p of (q.items ?? []).filter((x) => x.status === 'captured')) {
          const out = await recordLinkPayment(db, latest.razorpay_qr_id, s.id, { paymentId: p.id, amountPaise: p.amount, method: p.method, at: p.created_at }, 'paid', 'qr')
          recorded = recorded || out.recorded
        }
      }
      const { data: now } = await db.from('payment_links').select('status').eq('id', latest.id).single()
      if (now?.status !== 'paid' && r.status !== latest.status) await db.from('payment_links').update({ status: r.status, updated_at: new Date().toISOString() }).eq('id', latest.id)
      const { data: fresh } = await db.from('payment_links').select('*').eq('id', latest.id).single()
      return json({ link: fresh, recorded })
    }

    // ── cancel the open link ──
    if (action === 'cancel') {
      for (const l of open) {
        await rzp(`/payment_links/${l.razorpay_link_id}/cancel`, 'POST').catch(() => null)
        if (l.razorpay_qr_id) await rzp(`/payments/qr_codes/${l.razorpay_qr_id}/close`, 'POST').catch(() => null)
        await db.from('payment_links').update({ status: 'cancelled', qr_status: l.razorpay_qr_id ? 'closed' : null, updated_at: new Date().toISOString() }).eq('id', l.id)
      }
      return json({ cancelled: open.length })
    }

    // ── create (or reuse) a link for the balance due ──
    if (!s.invoice_finalized) return json({ error: 'Finalize the invoice first, then send the payment link.' }, 400)
    if (s.status === 'Cancelled') return json({ error: 'This booking is cancelled.' }, 400)
    const due = Math.round((Number(s.total_amount) - Number(s.paid_amount ?? 0)) * 100) / 100
    if (!(due > 0)) return json({ error: 'Nothing is due on this booking.' }, 400)

    const { data: co } = await db.from('company_settings').select('company_name').eq('id', 1).maybeSingle()
    const company = (co?.company_name as string | undefined) ?? 'Payment'
    /** Adds a UPI QR to a link row. A failure (e.g. QR codes not enabled on the Razorpay account) never blocks the link. */
    const addQr = async (rowId: string, linkId: string) => {
      try {
        const qr = await createUpiQr({ name: company, amountPaise: Math.round(due * 100),
          description: `Invoice ${s.invoice_number ?? ''} · AWB ${s.awb_number}`, notes: { shipment_id: s.id, awb: s.awb_number, link_id: linkId } })
        const { error: upErr } = await db.from('payment_links').update({ razorpay_qr_id: qr.id, qr_image_url: qr.image_url, qr_status: qr.status ?? 'active', updated_at: new Date().toISOString() }).eq('id', rowId)
        if (upErr) { // e.g. migration 029 not run yet: don't leave an orphan QR open
          await rzp(`/payments/qr_codes/${qr.id}/close`, 'POST').catch(() => null)
          return `UPI QR was made but could not be saved (${upErr.message}). Run 029_razorpay_upi_qr.sql in Supabase.`
        }
        return null
      } catch (e) { await logEdgeError('razorpay-link', e, { step: 'create UPI QR', awb: s.awb_number }); return `UPI QR could not be created: ${(e as Error).message}` }
    }

    const same = open.find((l) => Number(l.amount) === due)
    // ── add a UPI QR to the open link (links made before QR support, or after a failed attempt) ──
    if (action === 'qr') {
      if (!same) return json({ error: 'There is no open payment link for the amount due. Create the payment link first.' }, 400)
      const qrError = same.razorpay_qr_id && same.qr_status !== 'closed' ? null : await addQr(same.id, same.razorpay_link_id)
      const { data: fresh } = await db.from('payment_links').select('*').eq('id', same.id).single()
      return json({ link: fresh, qr_error: qrError })
    }
    if (same) {
      const qrError = same.razorpay_qr_id ? null : await addQr(same.id, same.razorpay_link_id)
      const { data: fresh } = await db.from('payment_links').select('*').eq('id', same.id).single()
      return json({ link: fresh, reused: true, qr_error: qrError })
    }
    for (const l of open) { // amount changed: the old link must not be paid any more
      await rzp(`/payment_links/${l.razorpay_link_id}/cancel`, 'POST').catch(() => null)
      if (l.razorpay_qr_id) await rzp(`/payments/qr_codes/${l.razorpay_qr_id}/close`, 'POST').catch(() => null)
      await db.from('payment_links').update({ status: 'cancelled', qr_status: l.razorpay_qr_id ? 'closed' : null, updated_at: new Date().toISOString() }).eq('id', l.id)
    }

    // Who pays: the billed party (To Pay → receiver, otherwise sender), unless billing details were set.
    const toPay = s.payment_mode === 'To Pay'
    const name = s.billing_company || s.billing_name || (toPay ? s.receiver_company || s.receiver_name : s.sender_company || s.sender_name)
    const phone = String(s.billing_phone || (toPay ? s.receiver_phone : s.sender_phone) || '').replace(/\D/g, '').slice(-10)
    const email = s.billing_email || (toPay ? s.receiver_email : s.sender_email) || undefined
    const created = await rzp<RzpLink>('/payment_links', 'POST', {
      amount: Math.round(due * 100), // paise
      currency: 'INR',
      accept_partial: false,
      reference_id: `${s.awb_number}-${Date.now().toString(36)}`.slice(0, 40), // must be unique per link
      description: `${company} · Invoice ${s.invoice_number ?? ''} · AWB ${s.awb_number}`.slice(0, 2048),
      customer: { name: name ?? undefined, ...(phone.length === 10 ? { contact: `+91${phone}` } : {}), ...(email ? { email } : {}) },
      notify: { sms: !!notify_sms && phone.length === 10, email: !!notify_email && !!email },
      reminder_enable: true,
      notes: { shipment_id: s.id, awb: s.awb_number, invoice: s.invoice_number ?? '' },
      // after paying, Razorpay sends the customer back to our tracking page (it adds razorpay_payment_link_status etc.)
      callback_url: `${appUrl()}/track?awb=${encodeURIComponent(s.awb_number)}`,
      callback_method: 'get',
    })

    const { data: row, error: insErr } = await db.from('payment_links').insert({
      shipment_id: s.id, razorpay_link_id: created.id, short_url: created.short_url, amount: due, status: created.status ?? 'created',
      customer_name: name, customer_phone: phone || null, customer_email: email ?? null,
      notify_sms: !!notify_sms && phone.length === 10, notify_email: !!notify_email && !!email, created_by: user.id,
    }).select('*').single()
    if (insErr) throw new Error(insErr.message)
    const qrError = await addQr(row.id, created.id)
    const { data: fresh } = await db.from('payment_links').select('*').eq('id', row.id).single()
    return json({ link: fresh, reused: false, qr_error: qrError })
  } catch (e) {
    await logEdgeError('razorpay-link', e)
    return json({ error: (e as Error).message }, 500)
  }
})