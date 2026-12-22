// /home/claude/cargoflow/api/og-invoice.ts
// Preview picture for a shared invoice link (/invoice/<token>): 1200×630 card with the company, invoice number,
// AWB, total and amount due. middleware.ts points WhatsApp's preview at /api/og-invoice?t=<token>.
// Vercel Function (Node.js runtime) using @vercel/og; the card is built from plain objects, so no JSX is needed.
// Node.js, not Edge: @vercel/og with its font is ~1.3 MB, over the 1 MB Edge limit on the Hobby plan (Node allows 250 MB).
import { ImageResponse } from '@vercel/og'

export const config = { runtime: 'nodejs', maxDuration: 10 }

// Vercel provides process.env at run time; this line only stops the editor error (no Node types in this project)
declare const process: { env: Record<string, string | undefined> }

const SB_URL = process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? ''
const SB_KEY = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? ''
// "Rs" instead of ₹: the image font may not have the rupee sign
const inr = (n: number) => `Rs ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

type Node = { type: string; props: Record<string, unknown> }
const h = (style: Record<string, unknown>, ...children: (Node | string | null | false)[]): Node =>
  ({ type: 'div', props: { style: { display: 'flex', ...style }, children: children.filter(Boolean) } })

type Inv = {
  shipment: { invoice_number: string | null; awb_number: string; total_amount: number; booking_date: string; receiver_city: string | null; sender_city: string | null; billing_name: string | null; billing_company: string | null }
  company: { company_name: string }
  paid: number
}

export async function GET(request: Request) {
  const t = new URL(request.url).searchParams.get('t') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(t)) return new Response('Not found', { status: 404 })
  const r = await fetch(`${SB_URL}/rest/v1/rpc/public_invoice`, {
    method: 'POST',
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: t }),
  })
  const d = r.ok ? ((await r.json()) as Inv | null) : null
  if (!d?.shipment) return new Response('Not found', { status: 404 })

  const s = d.shipment
  const total = Number(s.total_amount), due = Math.max(0, total - Number(d.paid || 0))
  const date = s.booking_date ? new Date(s.booking_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
  const billTo = s.billing_company || s.billing_name || ''

  const card = h({ width: 1200, height: 630, background: '#0f172a', alignItems: 'center', justifyContent: 'center', fontFamily: 'sans-serif' },
    h({ width: 1104, height: 534, boxSizing: 'border-box', flexDirection: 'column', justifyContent: 'space-between', background: '#ffffff', borderRadius: 32, padding: '44px 56px' },
      // header
      h({ justifyContent: 'space-between', alignItems: 'flex-start' },
        h({ flexDirection: 'column' },
          h({ fontSize: 30, fontWeight: 700, color: '#0f172a' }, d.company?.company_name ?? ''),
          h({ fontSize: 22, color: '#64748b', marginTop: 6 }, `AWB ${s.awb_number}${date ? ` · ${date}` : ''}`)),
        h({ fontSize: 22, fontWeight: 700, letterSpacing: 4, color: '#334155', border: '3px solid #0f172a', borderRadius: 12, padding: '8px 18px' }, 'TAX INVOICE')),
      // middle
      h({ flexDirection: 'column' },
        h({ fontSize: 24, color: '#64748b' }, 'Invoice'),
        h({ fontSize: 54, fontWeight: 800, color: '#0f172a' }, s.invoice_number ?? s.awb_number),
        billTo ? h({ fontSize: 24, color: '#475569', marginTop: 6 }, `Bill to ${billTo}`) : null,
        s.sender_city && s.receiver_city ? h({ fontSize: 22, color: '#94a3b8', marginTop: 4 }, `${s.sender_city} → ${s.receiver_city}`) : null),
      // money
      h({ justifyContent: 'space-between', alignItems: 'flex-end' },
        h({ flexDirection: 'column' },
          h({ fontSize: 22, color: '#64748b' }, 'Total'),
          h({ fontSize: 36, fontWeight: 700, color: '#0f172a' }, inr(total))),
        h({ flexDirection: 'column', alignItems: 'flex-end', background: due > 0 ? '#fff7ed' : '#ecfdf5', borderRadius: 20, padding: '16px 28px' },
          h({ fontSize: 22, fontWeight: 700, color: due > 0 ? '#c2410c' : '#047857' }, due > 0 ? 'AMOUNT DUE' : 'PAID'),
          h({ fontSize: 48, fontWeight: 800, color: due > 0 ? '#9a3412' : '#065f46' }, due > 0 ? inr(due) : inr(total))))),
  )

  return new ImageResponse(card as never, {
    width: 1200, height: 630,
    headers: { 'cache-control': 'public, max-age=300' },
  })
}