// /home/claude/cargoflow/src/components/QuickView.tsx
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import ShipmentDetail from '../pages/ShipmentDetail'

/** Slide-over panel with the full booking details, opened from the shipments table. */
export default function QuickView({ id, awb, onClose, onChanged }: { id: string; awb: string; onClose: () => void; onChanged: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30" onClick={onClose}>
      <div className="flex h-full w-full max-w-4xl flex-col bg-slate-50 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b bg-white px-5 py-3">
          <div className="font-semibold">Quick view · <span className="font-mono text-brand-600">{awb}</span></div>
          <div className="flex items-center gap-2">
            <Link to={`/shipments/${id}`} className="btn-ghost btn-sm">Open page ↗</Link>
            <button className="btn-ghost btn-sm" onClick={onClose} title="Close (Esc)">✕</button>
          </div>
        </div>
        <div className="flex-1 overflow-auto p-5"><ShipmentDetail shipmentId={id} onChanged={onChanged} /></div>
      </div>
    </div>
  )
}