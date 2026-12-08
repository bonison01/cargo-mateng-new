// /home/claude/cargoflow/src/pages/Book.tsx
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { MapPin } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { PinField, digits6, usePin } from '../components/public/PinField'
import { getQuote, serviceLabel, type QuoteOption } from '../lib/publicQuote'
import { openBookingReceipt, type BookingReceipt } from '../lib/bookingReceipt'

const digits10 = (s: string) => s.replace(/\D/g, '').slice(0, 10)
const line = 'w-full border-b border-slate-200 bg-transparent py-2.5 text-base text-slate-900 outline-none transition placeholder:text-slate-300 focus:border-brand-600'

function F({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return <label className={`block ${className}`}><span className="text-xs text-slate-400">{label}</span>{children}</label>
}
function Group({ n, title, children }: { n: string; title: string; children: ReactNode }) {
  return (
    <section className="border-t border-slate-100 pt-8">
      <div className="mb-6 flex items-baseline gap-3"><span className="font-mono text-xs text-slate-300">{n}</span><h2 className="text-lg font-semibold">{title}</h2></div>
      <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">{children}</div>
    </section>
  )
}

/** Shows the city / state / PIN that were already chosen in step 1, so nobody types them again. */
function PinNote({ place, state, pin }: { place: string; state: string; pin: string }) {
  const where = [place, state].filter(Boolean).join(', ')
  return (
    <span className="mt-2 flex items-center gap-1.5 text-xs text-emerald-700">
      <MapPin className="h-3.5 w-3.5 shrink-0" />
      {where ? `${where} · ` : ''}<b className="font-mono">{pin}</b> · added automatically
    </span>
  )
}

/** Typed address + the place, state and PIN from step 1 (a PIN typed by mistake in the address is removed). */
function fullAddress(addr: string, place: string, state: string, pin: string) {
  const clean = addr.replace(new RegExp(pin, 'g'), '').replace(/[\s,\-–]+$/g, '').trim()
  return `${[clean, place, state].filter(Boolean).join(', ')} – ${pin}`
}
const hasStreet = (addr: string) => /[a-zA-Z]/.test(addr) && addr.replace(/\D/g, '').length < addr.length - 2

const empty = {
  sName: '', sPhone: '', sEmail: '', sAddress: '',
  rName: '', rPhone: '', rAddress: '',
  goods: '', weight: '', boxes: '1', restricted: '0', pickup: false, notes: '',
  website: '', // honeypot: real users never see or fill this
}

/**
 * What the booking function gives back: the AWB number from create_public_booking ({ awb }), or only a
 * reference string from the older create_booking_request.
 */
function parseResult(raw: unknown): { ref: string; awb: string | null } {
  const v = Array.isArray(raw) ? raw[0] : raw
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    const ref = o.ref ?? o.reference ?? o.request_ref ?? o.request_no ?? ''
    const awb = o.awb ?? o.awb_number ?? null
    return { ref: String(ref), awb: awb ? String(awb) : null }
  }
  return { ref: String(v ?? ''), awb: null }
}

type Done = { ref: string; awb: string | null; phone: string; receipt: BookingReceipt }

export default function Book() {
  const [params] = useSearchParams()
  const [step, setStep] = useState<'pin' | 'form'>('pin')
  const [origin, setOrigin] = useState(digits6(params.get('from') ?? ''))
  const [dest, setDest] = useState(digits6(params.get('to') ?? ''))
  const o = usePin(origin)
  const d = usePin(dest)

  // Both PINs must be served AND the route must have a price in the database.
  const [routeOk, setRouteOk] = useState<boolean | null>(null)
  useEffect(() => {
    if (!(o.status === 'ok' && d.status === 'ok')) { setRouteOk(null); return }
    let alive = true
    getQuote({ originPin: origin, originState: o.state, destPin: dest, destState: d.state, weight: 1 })
      .then((r) => { if (alive) setRouteOk(r.length > 0) })
      .catch(() => { if (alive) setRouteOk(false) })
    return () => { alive = false }
  }, [o.status, d.status, origin, dest, o.state, d.state])

  const [f, setF] = useState(empty)
  const [opts, setOpts] = useState<QuoteOption[] | null>(null)
  const [svc, setSvc] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<Done | null>(null)
  const [copied, setCopied] = useState(false)
  const set = <K extends keyof typeof empty>(k: K, v: (typeof empty)[K]) => setF((p) => ({ ...p, [k]: v }))

  // live price from the database as the weight / boxes / pickup change
  useEffect(() => {
    if (step !== 'form' || !(Number(f.weight) > 0)) { setOpts(null); return }
    let alive = true
    const t = setTimeout(() => {
      getQuote({
        originPin: origin, originState: o.state, destPin: dest, destState: d.state,
        weight: Number(f.weight), boxes: Number(f.boxes) || 1, pickup: f.pickup,
      }).then((r) => {
        if (!alive) return
        setOpts(r)
        setSvc((prev) => (r.some((x) => x.service === prev) ? prev : r[0]?.service ?? ''))
      }).catch(() => { if (alive) setOpts(null) })
    }, 300)
    return () => { alive = false; clearTimeout(t) }
  }, [step, origin, dest, o.state, d.state, f.weight, f.boxes, f.pickup])

  const selected = opts?.find((x) => x.service === svc)
  const swap = () => { setOrigin(dest); setDest(origin) }
  const restart = () => { setF(empty); setDone(null); setCopied(false); setError(''); setOrigin(''); setDest(''); setStep('pin') }

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch { /* clipboard blocked: ignore */ }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (f.website) return // bot
    if (!selected) return setError('Enter the weight to choose a service.')
    if (f.sPhone.length !== 10 || f.rPhone.length !== 10) return setError('Phone numbers must be 10 digits.')
    if (!hasStreet(f.sAddress)) return setError('Enter the full pickup address (house no., street, locality). The PIN code is added automatically.')
    if (!hasStreet(f.rAddress)) return setError('Enter the full delivery address (house no., street, locality). The PIN code is added automatically.')

    const sAddress = fullAddress(f.sAddress, o.place, o.state, origin)
    const rAddress = fullAddress(f.rAddress, d.place, d.state, dest)

    setBusy(true); setError('')
    const payload = {
      origin_pin: origin, dest_pin: dest, origin_state: o.state, dest_state: d.state,
      origin_place: o.place, dest_place: d.place,
      lane: `${o.place || origin} → ${d.place || dest}`, service_type: svc,
      sender_name: f.sName, sender_phone: f.sPhone, sender_email: f.sEmail, sender_address: sAddress,
      receiver_name: f.rName, receiver_phone: f.rPhone, receiver_address: rAddress,
      goods: f.goods, approx_weight: f.weight, boxes: f.boxes || 1, restricted_boxes: f.restricted || 0,
      pickup_required: f.pickup, notes: f.notes, estimate: selected.total,
    }

    // 1) create the booking with its AWB straight away
    let res = await supabase.rpc('create_public_booking', { p: payload })
    // 2) if that fails for a technical reason (not a message meant for the customer), still save the request
    if (res.error && res.error.hint !== 'user') {
      console.warn('create_public_booking failed, saving a booking request instead:', res.error)
      res = await supabase.rpc('create_booking_request', { p: payload })
    }
    setBusy(false)
    if (res.error) return setError(res.error.message)

    const r = parseResult(res.data)
    setDone({
      ref: r.ref, awb: r.awb, phone: f.sPhone,
      receipt: {
        awb: r.awb, ref: r.ref,
        originPin: origin, originPlace: [o.place, o.state].filter(Boolean).join(', '),
        destPin: dest, destPlace: [d.place, d.state].filter(Boolean).join(', '),
        senderName: f.sName, senderPhone: f.sPhone, senderAddress: sAddress,
        receiverName: f.rName, receiverPhone: f.rPhone, receiverAddress: rAddress,
        goods: f.goods, boxes: Number(f.boxes) || 1, restricted: Number(f.restricted) || 0, weight: Number(f.weight),
        service: serviceLabel(svc), pickup: f.pickup, estimate: selected.total,
      },
    })
  }

  /* ── done ── */
  if (done) {
    return (
      <div className="mx-auto max-w-xl px-6 py-24 text-center">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-brand-50 text-2xl text-brand-600">✓</div>
        <h1 className="mt-6 text-4xl font-semibold tracking-tight">{done.awb ? 'Booking confirmed' : 'Request received'}</h1>

        {done.awb ? (
          <div className="mx-auto mt-8 max-w-sm rounded-2xl border border-brand-100 bg-brand-50/60 p-6">
            <p className="text-sm text-slate-500">Your AWB number</p>
            <div className="mt-1 break-all font-mono text-3xl font-semibold tracking-wide text-brand-700">{done.awb}</div>
            <button onClick={() => copy(done.awb!)} className="mt-3 text-sm font-medium text-brand-700 underline underline-offset-4 hover:text-brand-600">
              {copied ? 'Copied ✓' : 'Copy AWB number'}
            </button>
          </div>
        ) : (
          <>
            <p className="mt-2 text-slate-500">Reference number</p>
            <div className="mt-1 font-mono text-3xl font-semibold tracking-wide">{done.ref}</div>
          </>
        )}

        <p className="mx-auto mt-6 max-w-sm text-sm leading-relaxed text-slate-500">
          {done.awb ? (
            <>Keep your AWB number safe, you will need it to track the parcel. Our team will call you on <b className="text-slate-900">{done.phone}</b> to confirm the pickup and delivery details.</>
          ) : (
            <>Our team will call you on <b className="text-slate-900">{done.phone}</b> to confirm the booking and share your AWB number. You can then track it here using this phone number.</>
          )}
        </p>

        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <button onClick={() => openBookingReceipt(done.receipt)} className="rounded-full bg-brand-600 px-6 py-3 text-sm font-medium text-white transition hover:bg-brand-700">
            Download estimate receipt
          </button>
          <Link to="/track" className="rounded-full border border-slate-300 px-6 py-3 text-sm font-medium transition hover:border-slate-900">Track a parcel</Link>
          <button onClick={restart} className="rounded-full border border-slate-300 px-6 py-3 text-sm font-medium transition hover:border-slate-900">Book another</button>
        </div>
        <p className="mt-4 text-xs text-slate-400">The receipt shows an estimate. Final charges are confirmed after weighing.</p>
      </div>
    )
  }

  /* ── step 1: PIN codes ── */
  if (step === 'pin') {
    const bothOk = o.status === 'ok' && d.status === 'ok'
    return (
      <div className="mx-auto max-w-2xl px-6 pb-24 pt-16 sm:pt-24">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-600">Book a shipment</p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">Where is it going?</h1>
        <p className="mt-3 text-slate-500">Start with the pickup and delivery PIN codes. We’ll check we serve both.</p>

        <div className="mt-12 grid items-start gap-8 sm:grid-cols-[1fr_auto_1fr]">
          <PinField label="Pickup PIN code" value={origin} onChange={setOrigin} state={o} autoFocus />
          <button type="button" onClick={swap} title="Swap" aria-label="Swap PIN codes"
            className="mx-auto hidden h-11 w-11 place-items-center rounded-full border border-slate-200 text-slate-500 transition hover:border-slate-900 hover:text-slate-900 sm:mt-6 sm:grid">⇄</button>
          <PinField label="Delivery PIN code" value={dest} onChange={setDest} state={d} />
        </div>

        {bothOk && routeOk === false && (
          <p className="mt-2 text-sm text-red-600">We don’t have a service between these two PIN codes yet. <a href="tel:6009709928" className="underline">Call 6009709928</a></p>
        )}

        <div className="mt-12 flex flex-wrap items-center gap-4">
          <button type="button" disabled={!bothOk || routeOk !== true} onClick={() => setStep('form')}
            className="rounded-full bg-brand-600 px-8 py-3.5 text-sm font-medium text-white transition hover:bg-brand-700 disabled:opacity-30">
            Continue →
          </button>
          <span className="text-sm text-slate-400">We serve selected PIN codes only.</span>
        </div>
      </div>
    )
  }

  /* ── step 2: details ── */
  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl px-6 pb-40 pt-16 sm:pt-24">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-600">Book a shipment</p>
      <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">Send a parcel</h1>

      <div className="mt-6 flex flex-wrap items-center gap-3 text-sm">
        <span className="rounded-full bg-slate-100 px-4 py-1.5"><b className="font-mono">{origin}</b> · {o.place || '—'}</span>
        <span className="text-slate-300">→</span>
        <span className="rounded-full bg-slate-100 px-4 py-1.5"><b className="font-mono">{dest}</b> · {d.place || '—'}</span>
        <button type="button" onClick={() => setStep('pin')} className="text-slate-500 underline underline-offset-4 hover:text-slate-900">Change</button>
      </div>

      <div className="mt-12 space-y-12">
        <Group n="01" title="Parcel">
          <F label="What are you sending? *" className="sm:col-span-2"><input className={line} required placeholder="Clothes, books, electronics…" value={f.goods} onChange={(e) => set('goods', e.target.value)} /></F>
          <F label="Approx. weight (kg) *"><input className={line} type="number" required min={0.5} step={0.5} value={f.weight} onChange={(e) => set('weight', e.target.value)} /></F>
          <F label="Number of boxes"><input className={line} type="number" min={1} value={f.boxes} onChange={(e) => set('boxes', e.target.value)} /></F>
          <F label="Boxes with battery, cosmetic, powder or liquid"><input className={line} type="number" min={0} value={f.restricted} onChange={(e) => set('restricted', e.target.value)} /></F>
          <label className="flex items-end gap-3 pb-2 text-sm text-slate-700">
            <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={f.pickup} onChange={(e) => set('pickup', e.target.checked)} /> Pickup from sender address
          </label>
          <F label="Notes (optional)" className="sm:col-span-2"><input className={line} value={f.notes} onChange={(e) => set('notes', e.target.value)} /></F>

          {opts && opts.length > 1 && (
            <div className="sm:col-span-2">
              <span className="text-xs text-slate-400">Service</span>
              <div className="mt-2 inline-flex flex-wrap gap-1 rounded-full bg-slate-100 p-1">
                {opts.map((x) => (
                  <button key={x.service} type="button" onClick={() => setSvc(x.service)}
                    className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${svc === x.service ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{serviceLabel(x.service)}</button>
                ))}
              </div>
            </div>
          )}
        </Group>

        <Group n="02" title="Sender">
          <F label="Name *"><input className={line} required value={f.sName} onChange={(e) => set('sName', e.target.value)} /></F>
          <F label="Phone *"><input className={line} required inputMode="numeric" pattern="[0-9]{10}" maxLength={10} value={f.sPhone} onChange={(e) => set('sPhone', digits10(e.target.value))} /></F>
          <F label="Email (optional)" className="sm:col-span-2"><input className={line} type="email" value={f.sEmail} onChange={(e) => set('sEmail', e.target.value)} /></F>
          <F label="Pickup address *" className="sm:col-span-2">
            <textarea className={line} rows={2} required placeholder="House / building no., street, locality, landmark" value={f.sAddress} onChange={(e) => set('sAddress', e.target.value)} />
            <PinNote place={o.place} state={o.state} pin={origin} />
          </F>
        </Group>

        <Group n="03" title="Receiver">
          <F label="Name *"><input className={line} required value={f.rName} onChange={(e) => set('rName', e.target.value)} /></F>
          <F label="Phone *"><input className={line} required inputMode="numeric" pattern="[0-9]{10}" maxLength={10} value={f.rPhone} onChange={(e) => set('rPhone', digits10(e.target.value))} /></F>
          <F label="Delivery address *" className="sm:col-span-2">
            <textarea className={line} rows={2} required placeholder="House / building no., street, locality, landmark" value={f.rAddress} onChange={(e) => set('rAddress', e.target.value)} />
            <PinNote place={d.place} state={d.state} pin={dest} />
          </F>
        </Group>

        {/* honeypot */}
        <input tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" value={f.website} onChange={(e) => set('website', e.target.value)} />
      </div>

      {error && <p className="mt-8 text-sm text-red-600">{error}</p>}

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-4 px-6 py-4">
          <div>
            <div className="text-xs text-slate-400">Estimated · excluding GST</div>
            <div className="text-2xl font-light">{selected ? `₹${selected.total.toLocaleString('en-IN')}` : '—'}</div>
          </div>
          <button disabled={busy || !selected} className="rounded-full bg-brand-600 px-7 py-3 text-sm font-medium text-white transition hover:bg-brand-700 disabled:opacity-40">
            {busy ? 'Booking…' : 'Book shipment'}
          </button>
        </div>
      </div>
    </form>
  )
}