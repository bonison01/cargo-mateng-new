// /home/claude/cargoflow/src/components/BulkPayLinks.tsx
// Shipments → select several bookings → "Payment links": creates a Razorpay payment link + UPI QR for each booking
// that has a final invoice and money due (an open link for the same amount is reused, and gets a QR if it has none).
// Then share each one (WhatsApp / copy), or copy them all at once.
import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, CheckCircle2, Copy, ExternalLink, Link2, Loader2, MessageCircle, QrCode, XCircle } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { inr } from '../lib/charges'
import { Drawer } from './Drawer'
import { createPayLink, latestPayLinks, msgCarrier, payMessage, payPageUrl, publicInvoiceUrl, waNumber, LINK_OPEN, type PayLink } from '../lib/payLinks'

type Ship = {
  id: string; awb_number: string; invoice_number: string | null; invoice_finalized: boolean; total_amount: number; paid_amount: number | null
  status: string; payment_mode: string; sender_name: string | null; sender_phone: string | null; receiver_name: string | null; receiver_phone: string | null
  billing_name: string | null; billing_phone: string | null; public_token: string | null
  is_third_party: boolean | null; third_party_carrier: string | null
}
type Item = Ship & { due: number; skip: string | null; link: PayLink | null; state: 'idle' | 'busy' | 'done' | 'error'; msg: string }

const COLS = 'id, awb_number, invoice_number, invoice_finalized, total_amount, paid_amount, status, payment_mode, sender_name, sender_phone, receiver_name, receiver_phone, billing_name, billing_phone, public_token, is_third_party, third_party_carrier'
let company = ''

export default function BulkPayLinks({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null)
  const [sms, setSms] = useState(false)
  const [running, setRunning] = useState(false)
  const [finished, setFinished] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    (async () => {
      const [{ data }, links] = await Promise.all([
        supabase.from('shipments').select(COLS).in('id', ids),
        latestPayLinks(ids),
      ])
      if (!company) {
        const { data: co } = await supabase.from('company_settings').select('company_name').eq('id', 1).maybeSingle()
        company = (co as { company_name: string } | null)?.company_name ?? 'Mateng'
      }
      const order = new Map(ids.map((id, i) => [id, i]))
      const list = ((data as Ship[]) ?? []).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)).map((s): Item => {
        const due = Math.max(0, Math.round((Number(s.total_amount) - Number(s.paid_amount ?? 0)) * 100) / 100)
        const skip = s.status === 'Cancelled' ? 'Cancelled' : !s.invoice_finalized ? 'Invoice not finalized' : !(due > 0) ? 'Nothing due' : null
        const l = links[s.id]
        return { ...s, due, skip, link: l && LINK_OPEN(l) ? l : null, state: 'idle', msg: '' }
      })
      setItems(list)
    })()
  }, [ids])

  const ready = useMemo(() => (items ?? []).filter((i) => !i.skip), [items])
  const skipped = (items ?? []).length - ready.length
  const done = (items ?? []).filter((i) => i.state === 'done')
  const set = (id: string, patch: Partial<Item>) => setItems((xs) => (xs ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x)))

  async function run() {
    setRunning(true)
    for (const it of ready) {
      if (it.state === 'done') continue
      set(it.id, { state: 'busy', msg: '' })
      try {
        const r = await createPayLink(it.id, { sms, email: false })
        set(it.id, { state: 'done', link: r.link, msg: r.qr_error ? 'Link ready, but no UPI QR: ' + r.qr_error : r.reused ? 'Open link kept' : '' })
      } catch (e) {
        set(it.id, { state: 'error', msg: (e as Error).message })
      }
    }
    setRunning(false); setFinished(true)
  }

  const page = (l: PayLink) => payPageUrl(l.id)
  const payer = (s: Ship) => {
    const toPay = s.payment_mode === 'To Pay'
    return { name: s.billing_name || (toPay ? s.receiver_name : s.sender_name) || '', phone: s.billing_phone || (toPay ? s.receiver_phone : s.sender_phone) || '' }
  }
  const msgFor = (i: Item) => i.link ? payMessage({
    company, name: payer(i).name, awb: i.awb_number, invoice: i.invoice_number, amount: i.due, payUrl: i.link.short_url,
    qrPage: i.link.qr_image_url && i.link.qr_status !== 'closed' ? page(i.link) : null,
    invoiceUrl: i.public_token ? publicInvoiceUrl(i.public_token) : null, carrier: msgCarrier(i),
  }) : ''
  const copyAll = async () => {
    const text = done.filter((i) => i.link).map((i) => `*${i.awb_number}* · ${payer(i).name} · *${inr(i.due)}*\n👉 Pay: ${i.link!.short_url}${i.link!.qr_image_url ? `\n📲 UPI QR: ${page(i.link!)}` : ''}${i.public_token ? `\n📄 Invoice: ${publicInvoiceUrl(i.public_token)}` : ''}`).join('\n\n')
    await navigator.clipboard?.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1800)
  }
  const close = () => { if (finished) onDone(); else onClose() }

  return (
    <Drawer title="Payment links" subtitle={`${ids.length} booking${ids.length === 1 ? '' : 's'} selected`} onClose={close} width="max-w-2xl"
      footer={<>
        {finished && done.length > 0 && <button className="btn-ghost mr-auto" onClick={copyAll}>{copied ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy all links'}</button>}
        <button className="btn-ghost" onClick={close}>{finished ? 'Done' : 'Cancel'}</button>
        {!finished && (
          <button className="btn-primary" disabled={!items || running || !ready.length} onClick={run}>
            {running ? <Loader2 size={16} className="animate-spin" /> : <QrCode size={16} />}
            {running ? `Creating ${done.length + 1} of ${ready.length}…` : `Create ${ready.length} link${ready.length === 1 ? '' : 's'} + UPI QR`}
          </button>
        )}
      </>}>
      {!items ? <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" /> Loading bookings…</div> : <>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700">{ready.length} ready · {inr(ready.reduce((a, i) => a + i.due, 0))}</span>
          {skipped > 0 && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">{skipped} skipped</span>}
          <label className="ml-auto flex items-center gap-2 text-slate-600" title="Razorpay sends each customer an SMS with the link">
            <input type="checkbox" checked={sms} disabled={running || finished} onChange={(e) => setSms(e.target.checked)} /> Also SMS each customer (Razorpay)
          </label>
        </div>
        <p className="-mt-2 text-xs text-slate-500">Only bookings with a <b>final invoice</b> and money <b>due</b> get a link. A booking that already has an open link for the same amount keeps it (and gets a UPI QR if it has none).</p>

        <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
          {items.map((i) => {
            const p = payer(i)
            const wa = waNumber(p.phone)
            return (
              <li key={i.id} className={`flex items-start gap-3 px-3 py-2.5 ${i.skip ? 'opacity-60' : ''}`}>
                <div className="mt-0.5 shrink-0">
                  {i.skip ? <XCircle size={18} className="text-slate-300" />
                    : i.state === 'busy' ? <Loader2 size={18} className="animate-spin text-brand-600" />
                    : i.state === 'done' ? <CheckCircle2 size={18} className="text-emerald-600" />
                    : i.state === 'error' ? <AlertTriangle size={18} className="text-red-600" />
                    : i.link ? <Link2 size={18} className="text-slate-400" /> : <span className="block h-[18px] w-[18px] rounded-full border-2 border-slate-200" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-mono text-sm font-semibold">{i.awb_number}</span>
                    <span className="truncate text-sm">{p.name}</span>
                    <span className="ml-auto text-sm font-semibold tabular-nums">{i.skip ? '' : inr(i.due)}</span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {i.skip ? i.skip : i.state === 'error' ? <span className="text-red-600">{i.msg}</span>
                      : i.state === 'done' && i.link ? <>{i.msg && <span className={i.msg.startsWith('Link ready, but') ? 'text-amber-700' : ''}>{i.msg} · </span>}<a href={i.link.short_url} target="_blank" rel="noreferrer" className="font-mono text-indigo-700 hover:underline">{i.link.short_url.replace(/^https?:\/\//, '')}</a></>
                      : i.link ? 'Has an open link' : p.phone || 'No phone'}
                  </div>
                </div>
                {i.state === 'done' && i.link && (
                  <div className="flex shrink-0 items-center gap-1">
                    {i.link.qr_image_url && <a href={page(i.link)} target="_blank" rel="noreferrer" title="Open the UPI QR page"><img src={i.link.qr_image_url} alt="UPI QR" className="h-12 w-auto rounded ring-1 ring-slate-200" /></a>}
                    <a className={`grid h-8 w-8 place-items-center rounded-lg hover:bg-emerald-50 ${wa ? 'text-emerald-600' : 'pointer-events-none text-slate-300'}`} title={wa ? `WhatsApp ${p.phone}` : 'No phone number'}
                      href={wa ? `https://wa.me/${wa}?text=${encodeURIComponent(msgFor(i))}` : undefined} target="_blank" rel="noreferrer"><MessageCircle size={17} /></a>
                    <button className="inline-flex h-8 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 text-xs font-bold text-white hover:bg-indigo-700" title="Copy message (pay link, UPI QR page, invoice PDF)" onClick={() => navigator.clipboard?.writeText(msgFor(i))}><Copy size={14} strokeWidth={2.5} /> Copy</button>
                    {i.link.qr_image_url && <a className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" title="Open QR page" href={page(i.link)} target="_blank" rel="noreferrer"><ExternalLink size={16} /></a>}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </>}
    </Drawer>
  )
}