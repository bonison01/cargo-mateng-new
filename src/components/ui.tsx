// /home/claude/cargoflow/src/components/ui.tsx
import { useEffect, useRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react'
import JsBarcode from 'jsbarcode'
import type { ShipmentStatus } from '../lib/types'

export function Field({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
    </label>
  )
}

export function Input({ label, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <Field label={label} className={className}>
      <input className="input" {...rest} />
    </Field>
  )
}

export function Select({
  label, options, className, ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string; options: readonly string[] }) {
  return (
    <Field label={label} className={className}>
      <select className="input" {...rest}>
        {options.map((o) => <option key={o} value={o}>{o || '— Select —'}</option>)}
      </select>
    </Field>
  )
}

const STATUS_STYLE: Record<string, string> = {
  Booked: 'bg-slate-100 text-slate-700',
  'Picked Up': 'bg-sky-100 text-sky-700',
  'In Transit': 'bg-blue-100 text-blue-700',
  'Out for Delivery': 'bg-violet-100 text-violet-700',
  Delivered: 'bg-emerald-100 text-emerald-700',
  'On Hold': 'bg-amber-100 text-amber-800',
  RTO: 'bg-orange-100 text-orange-800',
  Cancelled: 'bg-red-100 text-red-700',
  'Booked with Carrier': 'bg-indigo-100 text-indigo-700', // third-party: handed to India Post etc.
}

export function StatusBadge({ status }: { status: ShipmentStatus | string }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[status] ?? 'bg-slate-100'}`}>
      {status}
    </span>
  )
}

export function Barcode({ value, height = 50, width = 1.6, fontSize = 14 }: { value: string; height?: number; width?: number; fontSize?: number }) {
  const ref = useRef<SVGSVGElement>(null)
  useEffect(() => {
    if (ref.current && value) {
      JsBarcode(ref.current, value, { format: 'CODE128', height, width, fontSize, margin: 0, displayValue: true })
    }
  }, [value, height, width, fontSize])
  return <svg ref={ref} />
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 p-10 text-sm text-slate-500">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600" />
      {label}
    </div>
  )
}

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="card p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  )
}