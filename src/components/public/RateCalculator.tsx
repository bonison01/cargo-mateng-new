// /home/claude/cargoflow/src/components/public/RateCalculator.tsx
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { PinField, usePin } from './PinField'
import { getQuote, serviceLabel, type QuoteOption } from '../../lib/publicQuote'

/** Standalone shipping-cost calculator. Prices come from the database; only the total is ever shown. */
export default function RateCalculator() {
  const [origin, setOrigin] = useState('')
  const [dest, setDest] = useState('')
  const o = usePin(origin)
  const d = usePin(dest)
  const [weight, setWeight] = useState('5')
  const [boxes, setBoxes] = useState('1')
  const [pickup, setPickup] = useState(false)

  const [opts, setOpts] = useState<QuoteOption[] | null>(null)
  const [svc, setSvc] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const ready = o.status === 'ok' && d.status === 'ok' && Number(weight) > 0

  useEffect(() => {
    if (!ready) { setOpts(null); return }
    let alive = true
    setBusy(true)
    const t = setTimeout(async () => {
      try {
        const r = await getQuote({
          originPin: origin, originState: o.state, destPin: dest, destState: d.state,
          weight: Number(weight), boxes: Number(boxes) || 1, pickup,
        })
        if (!alive) return
        setOpts(r)
        setSvc((prev) => (r.some((x) => x.service === prev) ? prev : r[0]?.service ?? ''))
        setErr('')
      } catch {
        if (alive) setErr('Couldn’t get a price right now. Please try again.')
      } finally {
        if (alive) setBusy(false)
      }
    }, 300)
    return () => { alive = false; clearTimeout(t) }
  }, [ready, origin, dest, weight, boxes, pickup, o.state, d.state])

  const selected = opts?.find((x) => x.service === svc)
  const line = 'w-full border-b border-slate-200 bg-transparent py-2 text-base text-slate-900 outline-none transition focus:border-brand-600'

  return (
    <div className="grid gap-12 md:grid-cols-2">
      <div className="space-y-8">
        <div className="grid grid-cols-2 gap-6">
          <PinField size="md" label="From PIN code" value={origin} onChange={setOrigin} state={o} />
          <PinField size="md" label="To PIN code" value={dest} onChange={setDest} state={d} />
        </div>

        <div className="grid grid-cols-2 gap-6">
          <label className="block"><span className="text-xs text-slate-400">Weight (kg)</span>
            <input className={line} type="number" min={0.5} step={0.5} value={weight} onChange={(e) => setWeight(e.target.value)} /></label>
          <label className="block"><span className="text-xs text-slate-400">Boxes</span>
            <input className={line} type="number" min={1} value={boxes} onChange={(e) => setBoxes(e.target.value)} /></label>
        </div>

        <label className="flex cursor-pointer items-center gap-3 text-sm text-slate-700">
          <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={pickup} onChange={(e) => setPickup(e.target.checked)} />
          Pickup from sender address
        </label>

        {opts && opts.length > 1 && (
          <div>
            <div className="mb-2 text-sm text-slate-500">Service</div>
            <div className="inline-flex flex-wrap gap-1 rounded-full bg-slate-100 p-1">
              {opts.map((x) => (
                <button key={x.service} type="button" onClick={() => setSvc(x.service)}
                  className={`rounded-full px-5 py-1.5 text-sm font-medium transition ${svc === x.service ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                  {serviceLabel(x.service)}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-col justify-between rounded-3xl bg-slate-50 p-8">
        <div>
          <div className="text-sm text-slate-500">Estimated total</div>
          {selected ? (
            <>
              <div className={`mt-2 text-6xl font-light tracking-tight text-slate-900 transition ${busy ? 'opacity-40' : ''}`}>₹{selected.total.toLocaleString('en-IN')}</div>
              <div className="mt-2 text-sm text-slate-500">{serviceLabel(selected.service)} · {selected.billed_weight} kg billed · incl. GST</div>
            </>
          ) : (
            <div className="mt-4 text-sm leading-relaxed text-slate-500">
              {err ? <span className="text-red-600">{err}</span>
                : opts && opts.length === 0 ? <>We don’t have a service on this route yet. <a href="tel:6009709928" className="underline">Call 6009709928</a></>
                : busy ? 'Calculating…'
                : 'Enter both PIN codes and the weight to see your price.'}
            </div>
          )}
        </div>
        <div className="mt-10 space-y-4">
          <p className="text-xs leading-relaxed text-slate-400">
            Estimate only. Handling, packaging and other charges may be added when your parcel is checked.
          </p>
          {selected && (
            <Link to={`/book?from=${origin}&to=${dest}`}
              className="inline-block rounded-full bg-brand-600 px-6 py-3 text-sm font-medium text-white transition hover:bg-brand-700">
              Book this shipment →
            </Link>
          )}
        </div>
      </div>
    </div>
  )
}