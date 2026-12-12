// /home/claude/cargoflow/src/pages/Estimate.tsx
import RateCalculator from '../components/public/RateCalculator'

export default function Estimate() {
  return (
    <div className="mx-auto max-w-5xl px-6 py-16 sm:py-24">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-600">Estimate</p>
      <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">What will it cost?</h1>
      <p className="mt-3 max-w-xl text-slate-500">Enter the pickup and delivery PIN codes and the weight to get an instant estimate.(Air only)</p>
      <div className="mt-14"><RateCalculator /></div>
    </div>
  )
}