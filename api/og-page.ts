// /home/claude/cargoflow/api/og-page.ts
// Link preview for WhatsApp (and Telegram, Facebook, iMessage, Slack…), on Vercel.
// The app builds its pages in the browser, so a preview robot sees an empty page. vercel.json sends ONLY robots
// asking for the two customer links here; people get the normal app:
//   /pay/<link id>    → api/og-page?kind=pay&id=…      → Razorpay UPI QR picture, "Pay ₹… · AWB …"
//   /invoice/<token>  → api/og-page?kind=invoice&id=… → invoice card picture (api/og-invoice), "Invoice … · Due ₹…"
export const config = { runtime: 'edge' }

// Vercel provides process.env at run time; this line only stops the editor error (no Node types in this project)
declare const process: { env: Record<string, string | undefined> }

const SB_URL = process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? ''
const SB_KEY = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? ''

const inr = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const UUID = /^[0-9a-f-]{36}$/i

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T | null> {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  })
  return r.ok ? ((await r.json()) as T) : null
}

function page(o: { url: string; title: string; description: string; image?: string | null; imageAlt?: string; site: string }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(o.site)}">
<meta property="og:url" content="${esc(o.url)}">
<meta property="og:title" content="${esc(o.title)}">
<meta property="og:description" content="${esc(o.description)}">
${o.image ? `<meta property="og:image" content="${esc(o.image)}">
<meta property="og:image:secure_url" content="${esc(o.image)}">
<meta property="og:image:alt" content="${esc(o.imageAlt ?? o.title)}">
<meta name="twitter:image" content="${esc(o.image)}">` : ''}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(o.title)}">
<meta name="twitter:description" content="${esc(o.description)}">
</head><body><a href="${esc(o.url)}">${esc(o.title)}</a></body></html>`
}

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=300' } })

type PayInfo = { amount: number; amount_paid: number; status: string; qr_image_url: string | null; awb: string; invoice: string | null; company: string }
type Inv = { shipment: { invoice_number: string | null; awb_number: string; total_amount: number }; company: { company_name: string }; paid: number }

export default async function handler(request: Request) {
  const q = new URL(request.url).searchParams
  const kind = q.get('kind'), id = q.get('id') ?? ''
  // the address the customer actually shared (the browser link), for og:url
  const host = request.headers.get('x-forwarded-host') ?? new URL(request.url).host
  const origin = `https://${host}`
  if (!UUID.test(id) || !SB_URL || !SB_KEY) return html(page({ url: origin, site: 'Payment', title: 'Payment', description: '' }), 404)

  try {
    if (kind === 'pay') {
      const p = await rpc<PayInfo>('pay_page', { p_id: id })
      if (p) {
        const due = Math.max(0, Number(p.amount) - Number(p.amount_paid ?? 0))
        const paid = p.status === 'paid'
        const open = p.status === 'created' || p.status === 'partially_paid'
        return html(page({
          url: `${origin}/pay/${id}`, site: p.company,
          title: paid ? `Paid · AWB ${p.awb}` : open ? `Pay ${inr(due)} · AWB ${p.awb}` : `Payment link no longer active · AWB ${p.awb}`,
          description: paid ? `${p.company} · Thank you, payment received.`
            : `${p.company}${p.invoice ? ` · Invoice ${p.invoice}` : ''} · Scan the UPI QR with GPay, PhonePe, Paytm or BHIM, or tap to pay online.`,
          image: open ? p.qr_image_url : null, imageAlt: `UPI QR to pay ${inr(due)}`,
        }))
      }
    } else if (kind === 'invoice') {
      const d = await rpc<Inv>('public_invoice', { p_token: id })
      if (d?.shipment) {
        const total = Number(d.shipment.total_amount), due = Math.max(0, total - Number(d.paid || 0))
        return html(page({
          url: `${origin}/invoice/${id}`, site: d.company?.company_name ?? 'Invoice',
          title: `Invoice ${d.shipment.invoice_number ?? d.shipment.awb_number} · ${d.company?.company_name ?? ''}`,
          description: `AWB ${d.shipment.awb_number} · Total ${inr(total)} · ${due > 0 ? `Due ${inr(due)}` : 'Paid'} · Tap to view and download the PDF.`,
          image: `${origin}/api/og-invoice?t=${id}`, imageAlt: 'Invoice summary',
        }))
      }
    }
  } catch { /* fall through */ }
  return html(page({ url: origin, site: 'Mateng', title: 'Link not found', description: 'Please ask us for a new link.' }), 404)
}