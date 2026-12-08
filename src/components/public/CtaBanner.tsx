// /home/claude/cargoflow/src/components/public/CtaBanner.tsx
// "Ready to ship?" call-to-action section, shown above the footer on public pages.
import { Link } from 'react-router-dom'
import { ArrowRight, PackageSearch } from 'lucide-react'

export default function CtaBanner() {
  return (
    <section className="bg-slate-50">
      <div className="mx-auto w-full max-w-6xl px-6 py-14 sm:py-16">
        <div className="flex flex-col items-start justify-between gap-6 rounded-3xl border border-slate-200 bg-white p-8 shadow-sm sm:flex-row sm:items-center sm:p-10">
          <div className="flex items-start gap-4">
            <span className="hidden h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand-50 text-brand-700 sm:grid">
              <PackageSearch className="h-6 w-6" />
            </span>
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-ink">Ready to ship?</h2>
              <p className="mt-1 text-slate-600">Book in minutes and follow your parcel at every step.</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              to="/book"
              className="group inline-flex h-11 items-center gap-1.5 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
            >
              Book a shipment <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link
              to="/track"
              className="inline-flex h-11 items-center rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-ink transition hover:bg-slate-50"
            >
              Track a parcel
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}