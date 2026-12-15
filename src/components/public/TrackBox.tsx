// /home/claude/cargoflow/src/components/public/TrackBox.tsx
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { fmtDate, fmtDateTime } from '../../lib/charges'
import { StatusBadge } from '../ui'
import { carrierTrackUrl } from '../../lib/network'

interface TrackResult {
  awb_number: string; status: string; origin: string; destination: string; booking_date: string
  expected_delivery: string | null; transport_mode: string; service_type: string; pieces: number
  third_party_carrier?: string | null; third_party_awb?: string | null; third_party_url?: string | null
  is_third_party?: boolean
  events: { status: string; location: string | null; remarks: string | null; at: string }[]
}
interface Summary {
  awb_number: string; status: string; origin: string | null; destination: string | null
  booking_date: string; expected_delivery: string | null; pieces: number
}
type View = { kind: 'single'; data: TrackResult } | { kind: 'list'; items: Summary[] } | { kind: 'none' }

async function fetchOne(awb: string): Promise<TrackResult | null> {
  const { data } = await supabase.rpc('track_shipment', { p_awb: awb })
  return (data as TrackResult) ?? null
}

/** Track by AWB number, phone number or email. Phone/email show every matching shipment. */
export default function TrackBox() {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? params.get('awb') ?? '')
  const [view, setView] = useState<View | null>(null)
  const [list, setList] = useState<Summary[] | null>(null) // kept so the user can go back to the list
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  const reveal = () => setTimeout(() => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60)

  async function byContact(v: string) {
    const { data, error: err } = await supabase.rpc('track_by_contact', { p_contact: v })
    if (err) throw err
    const items = (data as Summary[]) ?? []
    if (items.length === 0) return setView({ kind: 'none' })
    if (items.length === 1) {
      const one = await fetchOne(items[0].awb_number)
      return one ? setView({ kind: 'single', data: one }) : setView({ kind: 'none' })
    }
    setList(items)
    setView({ kind: 'list', items })
  }

  async function lookup(raw: string) {
    const v = raw.trim()
    if (!v) return
    setBusy(true); setError(''); setView(null); setList(null)
    try {
      if (v.includes('@')) await byContact(v)
      else {
        const one = await fetchOne(v) // AWB first
        if (one) setView({ kind: 'single', data: one })
        else if (v.replace(/\D/g, '').length >= 10) await byContact(v) // then phone number
        else setView({ kind: 'none' })
      }
    } catch {
      setError('Search is unavailable right now. Please try again in a moment.')
    } finally {
      setBusy(false); reveal()
    }
  }

  async function open(awb: string) {
    setBusy(true)
    const one = await fetchOne(awb)
    setBusy(false)
    if (one) { setView({ kind: 'single', data: one }); reveal() }
  }

  useEffect(() => { if (q) lookup(q) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e: FormEvent) => { e.preventDefault(); setParams({ q }); lookup(q) }

  return (
    <div>
      {params.get('razorpay_payment_link_status') === 'paid' && (
        <div className="mb-4 flex items-start gap-3 rounded-2xl bg-emerald-50 p-4 text-emerald-900 ring-1 ring-emerald-200">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-600 text-lg text-white">✓</span>
          <div>
            <div className="font-semibold">Payment received. Thank you!</div>
            <div className="text-sm text-emerald-800">Your payment{params.get('razorpay_payment_id') && <> (<span className="font-mono">{params.get('razorpay_payment_id')}</span>)</>} was successful. It may take a minute to show on your shipment below.</div>
          </div>
        </div>
      )}
      <form onSubmit={submit} className="flex items-end gap-3 border-b-2 border-slate-200 transition focus-within:border-brand-600">
        <input
          className="min-w-0 flex-1 bg-transparent py-4 text-xl tracking-wide text-slate-900 outline-none placeholder:text-slate-300 sm:text-2xl"
          placeholder="AWB number, phone or email" value={q} onChange={(e) => setQ(e.target.value)} autoFocus autoCapitalize="none" />
        <button disabled={busy || !q.trim()}
          className="mb-3 shrink-0 rounded-full bg-slate-900 px-6 py-3 text-sm font-medium text-white transition hover:bg-brand-600 disabled:opacity-30">
          {busy ? 'Checking…' : 'Track →'}
        </button>
      </form>
      <p className="mt-3 text-xs text-slate-400">Use the number on your receipt, or the phone number / email you booked with to see all your shipments.</p>

      <div ref={ref}>
        {error && <p className="mt-8 text-sm text-red-600">{error}</p>}
        {view?.kind === 'none' && (
          <p className="mt-8 text-slate-500">We couldn’t find a shipment for that. Please check the number or email and try again.</p>
        )}

        {view?.kind === 'list' && (
          <div className="mt-10">
            <div className="mb-3 text-sm text-slate-500">{view.items.length} shipments found</div>
            <ul className="divide-y divide-slate-100 border-y border-slate-100">
              {view.items.map((s) => (
                <li key={s.awb_number}>
                  <button type="button" onClick={() => open(s.awb_number)}
                    className="flex w-full items-center justify-between gap-4 py-4 text-left transition hover:bg-slate-50">
                    <div className="min-w-0">
                      <div className="font-mono text-sm text-slate-900">{s.awb_number}</div>
                      <div className="truncate text-sm text-slate-500">
                        {[s.origin, s.destination].filter(Boolean).join(' → ') || '—'} · {fmtDate(s.booking_date)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3"><StatusBadge status={s.status} /><span className="text-slate-300">›</span></div>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {view?.kind === 'single' && (
          <div className="mt-10 space-y-8">
            {list && (
              <button type="button" className="text-sm text-slate-500 hover:text-slate-900"
                onClick={() => setView({ kind: 'list', items: list })}>← All shipments ({list.length})</button>
            )}
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="font-mono text-sm text-slate-400">{view.data.awb_number}</div>
                <div className="mt-1 text-3xl font-semibold tracking-tight">
                  {view.data.origin} <span className="text-slate-300">→</span> {view.data.destination}
                </div>
              </div>
              <StatusBadge status={view.data.is_third_party && view.data.status === 'Booked with Carrier' ? `Booked with ${view.data.third_party_carrier || 'carrier'}` : view.data.status} />
            </div>

            {view.data.is_third_party && <CarrierHandoff d={view.data} />}

            <dl className="grid grid-cols-3 gap-4 border-y border-slate-100 py-5 text-sm">
              <div><dt className="text-xs text-slate-400">Booked</dt><dd className="mt-0.5 font-medium">{fmtDate(view.data.booking_date)}</dd></div>
              <div><dt className="text-xs text-slate-400">{view.data.is_third_party ? 'Carrier' : 'Expected'}</dt><dd className="mt-0.5 font-medium">{view.data.is_third_party ? view.data.third_party_carrier || '—' : fmtDate(view.data.expected_delivery)}</dd></div>
              <div><dt className="text-xs text-slate-400">Pieces</dt><dd className="mt-0.5 font-medium">{view.data.pieces}</dd></div>
            </dl>

            {!view.data.is_third_party && (view.data.third_party_carrier || view.data.third_party_awb) && (
              <p className="text-sm text-slate-600">
                Handed over to <b className="text-slate-900">{view.data.third_party_carrier}</b>
                {view.data.third_party_awb && <> · <span className="font-mono">{view.data.third_party_awb}</span></>}
                {view.data.third_party_url && <> · <a className="text-brand-600 underline underline-offset-4" href={view.data.third_party_url} target="_blank" rel="noreferrer">Track on carrier site ↗</a></>}
              </p>
            )}

            {view.data.is_third_party && <div className="text-xs font-medium uppercase tracking-wide text-slate-400">With us</div>}
            <ol className="relative ml-1.5 border-l border-slate-200">
              {view.data.events.map((e, i) => (
                <li key={i} className="relative pb-7 pl-7 last:pb-0">
                  <span className={`absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full ${i === 0 ? 'bg-brand-600 ring-4 ring-brand-100' : 'bg-slate-300'}`} />
                  <div className={i === 0 ? 'font-semibold text-slate-900' : 'font-medium text-slate-600'}>{e.status}</div>
                  <div className="text-xs text-slate-400">{fmtDateTime(e.at)}{e.location && ` · ${e.location}`}</div>
                  {e.remarks && <div className="mt-1 text-sm text-slate-500">{e.remarks}</div>}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  )
}

/** Third-party booking: we take the booking and book it with the carrier (India Post etc.); the carrier tracks it from there. */
function CarrierHandoff({ d }: { d: TrackResult }) {
  const [copied, setCopied] = useState(false)
  const carrier = d.third_party_carrier || 'the carrier'
  const no = d.third_party_awb
  const url = d.third_party_url || carrierTrackUrl(d.third_party_carrier, no)
  if (d.status === 'Cancelled') return null
  if (!no) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
        <div className="font-semibold text-amber-900">We have your booking</div>
        <p className="mt-1 text-sm text-amber-900/80">
          We are booking this parcel with <b>{carrier}</b>. Once it is booked, their tracking ID appears here and you can follow the delivery on the {carrier} website.
        </p>
      </div>
    )
  }
  const copy = async () => { try { await navigator.clipboard.writeText(no); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* ignore */ } }
  return (
    <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-5">
      <div className="text-xs font-medium uppercase tracking-wide text-indigo-500">Now with {carrier}</div>
      <p className="mt-1 text-sm text-indigo-950/80">
        Your parcel is booked with <b>{carrier}</b>. From here {carrier} delivers it and updates its status. Track it on their website with this tracking ID:
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="rounded-lg bg-white px-3 py-2 font-mono text-lg font-semibold tracking-wide text-slate-900 ring-1 ring-indigo-200">{no}</span>
        <button type="button" onClick={copy} className="rounded-full px-3 py-2 text-sm font-medium text-indigo-700 ring-1 ring-indigo-300 hover:bg-white">{copied ? 'Copied ✓' : 'Copy'}</button>
        {url && (
          <a href={url} target="_blank" rel="noreferrer" className="rounded-full bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">Track on {carrier} ↗</a>
        )}
      </div>
    </div>
  )
}