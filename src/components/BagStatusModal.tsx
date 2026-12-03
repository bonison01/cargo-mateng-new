// /home/claude/cargoflow/src/components/BagStatusModal.tsx
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { BAG_STATUSES, type Bag, type Location } from '../lib/types'

/** What each bag status does to the bookings inside it. */
export const BAG_EFFECT: Record<string, string> = {
  Open: 'Bookings can be added/removed.',
  Sealed: 'Logged on each booking; status unchanged. Until the bag is Received, bookings in it can only change status through the bag.',
  Dispatched: 'Bookings → In Transit.',
  'In Transit': 'Bookings → In Transit (with this location).',
  'Arrived at Warehouse': 'Bookings → In Transit, location = warehouse.',
  'Out for Delivery': 'Bookings → Out for Delivery.',
  Received: 'Bookings → In Transit at destination. From now on each booking\'s status (Out for Delivery, Delivered…) is updated individually in Shipments.',
  Closed: 'Bag closed; bookings unchanged.',
}
const NEXT: Record<string, Bag['status']> = {
  Open: 'Sealed', Sealed: 'Dispatched', Dispatched: 'In Transit', 'In Transit': 'Arrived at Warehouse',
  'Arrived at Warehouse': 'Out for Delivery', 'Out for Delivery': 'Received', Received: 'Closed', Closed: 'Closed',
}

/** Update one bag, or several selected bags at once (pass `bags`). */
export default function BagStatusModal({ bag: one, bags, onClose, onSaved }: { bag?: Bag; bags?: Bag[]; onClose: () => void; onSaved: (msg: string) => void }) {
  const list = bags ?? (one ? [one] : [])
  const bag = list[0]
  const many = list.length > 1
  const [status, setStatus] = useState<Bag['status']>(NEXT[bag.status])
  const [locations, setLocations] = useState<Location[]>([])
  const [locId, setLocId] = useState('')
  const [locText, setLocText] = useState('')
  const [remarks, setRemarks] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { supabase.from('locations').select('*').eq('is_active', true).order('name').then(({ data }) => setLocations((data as Location[]) ?? [])) }, [])

  async function save() {
    setBusy(true); setError('')
    let bookings = 0; const done: string[] = []; const failed: string[] = []
    for (const b of list) {
      const { data, error } = await supabase.rpc('update_bag_status', {
        p_bag: b.id, p_status: status, p_location_id: locId || null, p_location: locText || null, p_remarks: remarks || null,
      })
      if (error) failed.push(`${b.bag_code}: ${error.message}`)
      else { done.push(b.bag_code); bookings += (data as { bookings_updated: number }).bookings_updated }
    }
    setBusy(false)
    if (failed.length && !done.length) return setError(failed.join('\n'))
    const head = many ? `${done.length} bag(s) → ${status}` : `${bag.bag_code} → ${status}`
    onSaved(`${head}. ${bookings} booking(s) updated.${failed.length ? ` Not changed: ${failed.join('; ')}` : ''}`)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
      <div className="card w-full max-w-md space-y-3 p-6" onClick={(e) => e.stopPropagation()}>
        <div>
          <h3 className="text-lg font-semibold">Update bag status</h3>
          {many
            ? <p className="text-sm text-slate-500"><b>{list.length} bags</b>: <span className="font-mono text-xs">{list.map((b) => b.bag_code).join(', ')}</span></p>
            : <p className="text-sm text-slate-500"><span className="font-mono">{bag.bag_code}</span> · now <b>{bag.status}</b>{bag.current_location && ` at ${bag.current_location}`}</p>}
        </div>
        <label className="block"><span className="label">New status</span>
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value as Bag['status'])}>
            {BAG_STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
          <span className="mt-1 block text-xs text-slate-500">{BAG_EFFECT[status]}</span></label>
        <label className="block"><span className="label">Warehouse / hub</span>
          <select className="input" value={locId} onChange={(e) => { setLocId(e.target.value); if (e.target.value) setLocText('') }}>
            <option value="">— Choose a company location —</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name} · {l.city} {l.pincode}</option>)}
          </select></label>
        <label className="block"><span className="label">…or other place (partner warehouse, airport, vehicle)</span>
          <input className="input" value={locText} onChange={(e) => { setLocText(e.target.value); if (e.target.value) setLocId('') }} placeholder="e.g. Guwahati transit hub" /></label>
        <label className="block"><span className="label">Remarks</span>
          <input className="input" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. Truck AS01 1234, unloaded at bay 3" /></label>
        {error && <p className="whitespace-pre-line text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy || (!many && status === bag.status && !locId && !locText)} onClick={save}>{busy ? 'Updating…' : many ? `Update ${list.length} bags & bookings` : 'Update bag & bookings'}</button>
        </div>
      </div>
    </div>
  )
}