// /home/claude/cargoflow/src/pages/Track.tsx
import { Logo } from '../components/Layout'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { fmtDate, fmtDateTime } from '../lib/charges'
import { StatusBadge } from '../components/ui'

interface TrackResult {
  awb_number: string; status: string; origin: string; destination: string; booking_date: string
  expected_delivery: string | null; transport_mode: string; service_type: string; pieces: number
  third_party_carrier?: string | null; third_party_awb?: string | null; third_party_url?: string | null
  events: { status: string; location: string | null; remarks: string | null; at: string }[]
}

export default function Track() {
  const [params, setParams] = useSearchParams()
  const [awb, setAwb] = useState(params.get('awb') ?? '')
  const [res, setRes] = useState<TrackResult | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)

  async function lookup(value: string) {
    if (!value.trim()) return
    setBusy(true)
    const { data } = await supabase.rpc('track_shipment', { p_awb: value.trim() })
    setRes((data as TrackResult) ?? null); setBusy(false)
  }
  useEffect(() => { if (params.get('awb')) lookup(params.get('awb')!) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e: FormEvent) => { e.preventDefault(); setParams({ awb }); lookup(awb) }

  return (
    <div className="min-h-screen">
      <header className="bg-brand-600 px-5 pb-20 pt-8 text-white sm:pt-10">
        <div className="mx-auto max-w-2xl">
          <Link to="/"><Logo place="tracking" /></Link>
          <h1 className="mt-8 text-3xl font-bold text-white sm:text-4xl">Track your shipment</h1>
          <p className="mt-1 text-white/70">Enter the AWB number printed on your receipt or label.</p>
        </div>
      </header>
      <main className="mx-auto -mt-12 max-w-2xl space-y-4 px-4 pb-10">
        <form onSubmit={submit} className="card flex gap-2 p-2 shadow-lg shadow-brand-900/10">
          <input className="input h-12 flex-1 border-0 font-mono text-lg tracking-wide focus:ring-0" inputMode="numeric" placeholder="AWB number" value={awb} onChange={(e) => setAwb(e.target.value)} autoFocus />
          <button className="btn-primary h-12 px-6" disabled={busy}>{busy ? 'Checking…' : 'Track'}</button>
        </form>
        {res === null && <p className="card p-6 text-center text-slate-500">No shipment found for that AWB number.</p>}
        {res && (
          <div className="card space-y-5 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><div className="text-xs text-slate-500">AWB</div><div className="font-mono text-xl font-bold">{res.awb_number}</div></div>
              <StatusBadge status={res.status} />
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div><div className="text-xs text-slate-500">From</div>{res.origin}</div>
              <div><div className="text-xs text-slate-500">To</div>{res.destination}</div>
              <div><div className="text-xs text-slate-500">Booked</div>{fmtDate(res.booking_date)}</div>
              <div><div className="text-xs text-slate-500">Expected</div>{fmtDate(res.expected_delivery)}</div>
            </div>
            {(res.third_party_carrier || res.third_party_awb) && (
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                Handed over to <b>{res.third_party_carrier}</b>{res.third_party_awb && <> · tracking no. <b className="font-mono">{res.third_party_awb}</b></>}
                {res.third_party_url && <> · <a className="text-brand-600" href={res.third_party_url} target="_blank" rel="noreferrer">Track on carrier site ↗</a></>}
              </div>
            )}
            <ol className="relative ml-2 border-l-2 border-slate-200">
              {res.events.map((e, i) => (
                <li key={i} className="mb-5 ml-5">
                  <span className={`absolute -left-[7px] mt-1 h-3 w-3 rounded-full ${i === 0 ? 'bg-brand-600 ring-4 ring-brand-100' : 'bg-slate-300'}`} />
                  <div className="font-medium">{e.status}</div>
                  <div className="text-xs text-slate-500">{fmtDateTime(e.at)}{e.location && ` · ${e.location}`}</div>
                  {e.remarks && <div className="text-sm text-slate-600">{e.remarks}</div>}
                </li>
              ))}
            </ol>
          </div>
        )}
      </main>
    </div>
  )
}