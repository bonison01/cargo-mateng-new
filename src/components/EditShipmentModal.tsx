// /home/claude/cargoflow/src/components/EditShipmentModal.tsx
import { useEffect } from 'react'
import ShipmentForm from '../pages/ShipmentForm'
import type { Shipment } from '../lib/types'

/** Popup with the complete booking form (same fields as the full booking page). */
export default function EditShipmentModal({ s, onClose, onSaved }: { s: Shipment; onClose: () => void; onSaved: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', esc)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = '' }
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 p-2 sm:p-6" onClick={onClose}>
      <div className="flex max-h-full w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-slate-50 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b bg-white px-5 py-3">
          <div>
            <h3 className="font-semibold">Edit booking <span className="font-mono text-brand-600">{s.awb_number}</span></h3>
            <p className="text-xs text-slate-500">{s.sender_city} → {s.receiver_city} · {s.pieces} box(es){s.needs_review ? ' · quick booking, needs details' : ''}</p>
          </div>
          <button className="btn-ghost btn-sm" onClick={onClose} title="Close (Esc)">✕</button>
        </div>
        <div className="flex-1 overflow-auto p-5">
          <ShipmentForm shipmentId={s.id} onDone={onSaved} onCancel={onClose} />
        </div>
      </div>
    </div>
  )
}