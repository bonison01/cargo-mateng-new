// /home/claude/cargoflow/src/pages/Home.tsx
import { useState } from 'react'
import { Link } from 'react-router-dom'
import TrackBox from '../components/public/TrackBox'

const OFFICE = {
  lines: ['House No. 55, Ground Floor', 'Tyagi Mohalla, Chattarpur', 'New Delhi – 110074'],
  landmark: 'Opposite to Hare Krishna Center, Near Axis Bank ATM',
  phone: '6009729928',
  mapUrl: 'https://www.google.com/maps?q=28.498890,77.182220',
}
const SUPPORT = [
  { label: 'Cargo support', phone: '6009709928', hours: '9 AM – 5 PM' },
  { label: 'Hyperlocal orders(Manipur)', phone: '8787649928', hours: '8 AM – 6 PM' },
  { label: 'Hyperlocal support(Manipur)', phone: '8798009341', hours: '9 AM – 5 PM' },
]

export default function Home() {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    const text = `${OFFICE.lines.join(', ')}. ${OFFICE.landmark}. Phone: ${OFFICE.phone}`
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1600) } catch { /* ignore */ }
  }

  return (
    <>
      {/* tracking first */}
      <section className="flex min-h-[78vh] items-center px-6 py-16">
        <div className="mx-auto w-full max-w-2xl">
          {/* <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-600">Delhi ⇄ Imphal cargo</p> */}
          <h1 className="mt-4 text-5xl font-semibold tracking-tight sm:text-6xl">Where’s your parcel?</h1>
          <div className="mt-10"><TrackBox /></div>
          <p className="mt-10 text-sm text-slate-500">
            Sending something?{' '}
            <Link to="/book" className="font-medium text-slate-900 underline decoration-slate-300 underline-offset-4 hover:decoration-brand-600">Book a shipment →</Link>
          </p>
        </div>
      </section>

      {/* send to delhi */}
      <section id="send" className="scroll-mt-20 border-t border-slate-100 py-20">
        <div className="mx-auto grid max-w-5xl gap-12 px-6 md:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-600">How to Send (Using a Third-Party Service)</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight">Our Delhi office</h2>
            <div className="mt-8 space-y-1 text-xl font-medium leading-snug">{OFFICE.lines.map((l) => <div key={l}>{l}</div>)}</div>
            <p className="mt-3 text-slate-500">{OFFICE.landmark}</p>
            <p className="mt-6 text-sm text-slate-500">Receiver number (Delhi)</p>
            <a href={`tel:${OFFICE.phone}`} className="text-2xl font-semibold text-brand-600">{OFFICE.phone}</a>
            <div className="mt-6 flex flex-wrap gap-3">
              <button type="button" onClick={copy} className="rounded-full border border-slate-300 px-5 py-2 text-sm font-medium transition hover:border-slate-900">
                {copied ? 'Copied ✓' : 'Copy address'}
              </button>
              <a href={OFFICE.mapUrl} target="_blank" rel="noreferrer" className="rounded-full border border-slate-300 px-5 py-2 text-sm font-medium transition hover:border-slate-900">
                View on map ↗
              </a>
            </div>
          </div>
          <div className="space-y-6 md:pt-12">
            <div className="rounded-3xl bg-slate-50 p-6 text-sm">
              <div className="mb-3 text-xs font-semibold uppercase tracking-widest text-slate-400">Example · sender Laishram Manikanta, 1234567890</div>
              <dl className="grid grid-cols-[5.5rem_1fr] gap-y-2">
                <dt className="text-slate-400">Name</dt><dd className="font-medium">Laishram Manikanta</dd>
                <dt className="text-slate-400">Address</dt><dd>House No. 55, Ground Floor, <b>1234567890</b>, Tyagi Mohalla, Chattarpur, New Delhi – 110074</dd>
                <dt className="text-slate-400">Landmark</dt><dd>{OFFICE.landmark}</dd>
                <dt className="text-slate-400">Phone</dt><dd className="font-medium">{OFFICE.phone}</dd>
              </dl>
            </div>
            <ol className="space-y-2 text-sm text-slate-600">
              {['Choose Office Address for delivery.', 'Preferred delivery timing: 10:00 AM – 5:00 PM.', 'Include your phone number along with the address.'].map((t, i) => (
                <li key={t} className="flex gap-4"><span className="font-mono text-slate-300">0{i + 1}</span>{t}</li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* contact */}
      <section id="contact" className="scroll-mt-20 border-t border-slate-100 py-20">
        <div className="mx-auto max-w-5xl px-6">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-600">Contact</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight">We’re here to help</h2>
          <div className="mt-10 grid gap-px overflow-hidden rounded-3xl bg-slate-200 sm:grid-cols-3">
            {SUPPORT.map((s) => (
              <a key={s.label} href={`tel:${s.phone}`} className="group bg-white p-8 transition hover:bg-slate-50">
                <div className="text-sm text-slate-500">{s.label}</div>
                <div className="mt-2 text-2xl font-semibold tracking-tight group-hover:text-brand-600">{s.phone}</div>
                <div className="mt-1 text-xs text-slate-400">{s.hours}</div>
              </a>
            ))}
          </div>
          <a className="mt-8 inline-block text-sm font-medium underline decoration-slate-300 underline-offset-4 hover:decoration-brand-600"
            href={`https://wa.me/91${SUPPORT[0].phone}?text=${encodeURIComponent('Hi, I would like to book a cargo shipment.')}`} target="_blank" rel="noreferrer">
            Message cargo support on WhatsApp ↗
          </a>
        </div>
      </section>
    </>
  )
}