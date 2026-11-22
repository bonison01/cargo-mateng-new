// /home/claude/cargoflow/src/components/StatusModal.tsx
import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { STATUSES, type ShipmentStatus } from '../lib/types'

interface Props {
  shipmentId: string
  awb: string
  current: ShipmentStatus
  onClose: () => void
  onSaved: () => void
}

export default function StatusModal({ shipmentId, awb, current, onClose, onSaved }: Props) {
  const nextIdx = Math.min(STATUSES.indexOf(current) + 1, 4)
  const [status, setStatus] = useState<ShipmentStatus>(current === 'Delivered' ? current : STATUSES[nextIdx])
  const [location, setLocation] = useState('')
  const [remarks, setRemarks] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    setSaving(true); setError('')
    const { error } = await supabase.from('shipment_events').insert({
      shipment_id: shipmentId, status, location: location || null, remarks: remarks || null,
    })
    setSaving(false)
    if (error) return setError(error.message)
    onSaved()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
      <div className="card w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-semibold">Update status</h3>
        <p className="mb-4 text-sm text-slate-500">AWB {awb} · currently <b>{current}</b></p>
        <div className="space-y-3">
          <label className="block">
            <span className="label">New status</span>
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value as ShipmentStatus)}>
              {STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="label">Location / Hub</span>
            <input className="input" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Mumbai Hub" />
          </label>
          <label className="block">
            <span className="label">Remarks</span>
            <textarea className="input" rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)}
              placeholder={status === 'Delivered' ? 'Received by…' : ''} />
          </label>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={saving || status === current} onClick={save}>
            {saving ? 'Saving…' : 'Update'}
          </button>
        </div>
      </div>
    </div>
  )
}
