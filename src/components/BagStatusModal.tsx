// /home/claude/cargoflow/src/components/BagStatusModal.tsx
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { BAG_STATUSES, type Bag, type Location } from '../lib/types'

/** What each bag status does to the bookings inside it. */
export const BAG_EFFECT: Record<string, string> = {
  Open: 'Bookings can be added/removed.',
  Sealed: 'Logged on each booking; status unchanged. Until the bag is Arrived at Warehouse, bookings in it can only change status through the bag.',
  Dispatched: 'Bookings → In Transit.',
  'In Transit': 'Bookings → In Transit (with this location).',
  'Arrived at Warehouse': 'Bookings → In Transit, location = warehouse. From now on each booking\'s status (Out for Delivery, Delivered…) is updated individually in Shipments.',
  'Out for Delivery': 'Bookings → Out for Delivery.',
  Received: 'Bookings → In Transit at destination. Each booking\'s status (Out for Delivery, Delivered…) is updated individually in Shipments.',
  Closed: 'Bag closed; bookings unchanged.',
}
const ARRIVED = 'Arrived at Warehouse'

/** Lower-case words padded with spaces, so only whole words match. */
const words = (v?: string | null) => ` ${(v ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `

/** Is this place the bag's destination? Matches the PIN code, or the warehouse name / city, in the destination text. */
function isDestination(destination: string | null | undefined, place: { name?: string | null; city?: string | null; pincode?: string | null }) {
  const dest = words(destination)
  const pin = dest.match(/ (\d{6}) /)?.[1]
  // A PIN in the destination is the most exact clue, so it decides on its own.
  if (pin && place.pincode) return String(place.pincode).trim() === pin
  return [place.name, place.city].map(words).some((w) => w.trim() !== '' && dest.includes(w))
}

/** Update one bag, or several selected bags at once (pass `bags`). */
export default function BagStatusModal({ bag: one, bags, onClose, onSaved }: { bag?: Bag; bags?: Bag[]; onClose: () => void; onSaved: (msg: string) => void }) {
  const list = bags ?? (one ? [one] : [])
  const bag = list[0]
  const many = list.length > 1
  // '' = keep each bag's own status. The status changes only when the user picks one in the dropdown.
  const [picked, setPicked] = useState<Bag['status'] | ''>('')
  const changing = picked !== '' && (many || picked !== bag.status)
  const [locations, setLocations] = useState<Location[]>([])
  // null = the user hasn't touched the location fields, so the default below is shown.
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null)
  const [remarks, setRemarks] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { supabase.from('locations').select('*').eq('is_active', true).order('name').then(({ data }) => setLocations((data as Location[]) ?? [])) }, [])

  // A bag can be placed at its destination only when its status is (or is being set to) Arrived at Warehouse.
  const blocked = (place: Parameters<typeof isDestination>[1]) =>
    list.some((b) => (picked || b.status) !== ARRIVED && isDestination(b.destination, place))

  // Last saved place, when all selected bags share one. A company warehouse goes in the dropdown, anything else in "other place".
  const none = { id: '', text: '' }
  const last = list.every((b) => b.current_location === bag.current_location) ? bag.current_location?.trim() ?? '' : ''
  const lastLoc = locations.find((l) => [l.name, `${l.name} ${l.city}`, `${l.name} ${l.city} ${l.pincode}`].some((v) => words(v) === words(last)))
  const saved = !last || !locations.length ? none : lastLoc ? { id: lastLoc.id, text: '' } : { id: '', text: last }
  // Arrived: the destination warehouse, when all selected bags point to the same single one.
  const arriving = list.every((b) => (picked || b.status) === ARRIVED)
  const destLocs = locations.filter((l) => list.every((b) => isDestination(b.destination, l)))
  const fallback = arriving
    ? (destLocs.length === 1 ? { id: destLocs[0].id, text: '' } : none)
    // never pre-fill a place that isn't allowed for this status
    : (lastLoc ? blocked(lastLoc) : blocked({ name: last })) ? none : saved
  const { id: locId, text: locText } = edit ?? fallback
  const moved = !!(locId || locText) && (locId !== saved.id || locText !== saved.text)

  const chosen = locations.find((l) => l.id === locId)
  // Typed text is checked too, so the destination can't be entered by hand instead.
  const notAllowed = chosen ? blocked(chosen) : !!locText.trim() && (blocked({ name: locText.trim() }) ||
    list.some((b) => (picked || b.status) !== ARRIVED && words(locText).includes(words(b.destination)) && !!b.destination?.trim()) ||
    locations.some((l) => words(locText).includes(words(l.name)) && blocked(l)))

  async function save() {
    if (notAllowed) return
    setBusy(true); setError('')
    let bookings = 0; const done: string[] = []; const failed: string[] = []
    for (const b of list) {
      const { data, error } = await supabase.rpc('update_bag_status', {
        p_bag: b.id, p_status: picked || b.status, p_location_id: locId || null, p_location: locText || null, p_remarks: remarks || null,
      })
      if (error) failed.push(`${b.bag_code}: ${error.message}`)
      else { done.push(b.bag_code); bookings += (data as { bookings_updated: number }).bookings_updated }
    }
    setBusy(false)
    if (failed.length && !done.length) return setError(failed.join('\n'))
    const who = many ? `${done.length} bag(s)` : bag.bag_code
    const head = changing ? `${who} → ${picked}` : `${who} updated, status unchanged`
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
          <select className="input" value={picked} onChange={(e) => setPicked(e.target.value as Bag['status'] | '')}>
            <option value="">{many ? 'Keep current status' : `Keep current status (${bag.status})`}</option>
            {BAG_STATUSES.filter((s) => many || s !== bag.status).map((s) => <option key={s}>{s}</option>)}
          </select>
          <span className="mt-1 block text-xs text-slate-500">{picked ? BAG_EFFECT[picked] : 'Bag status will not change.'}</span></label>
        <label className="block"><span className="label">Warehouse / hub</span>
          <select className="input" value={locId} onChange={(e) => setEdit({ id: e.target.value, text: e.target.value ? '' : locText })}>
            <option value="">— Choose a company location —</option>
            {locations.map((l) => <option key={l.id} value={l.id} disabled={blocked(l)}>{l.name} · {l.city} {l.pincode}{blocked(l) ? ' (destination: needs Arrived status)' : ''}</option>)}
          </select></label>
        <label className="block"><span className="label">…or other place (partner warehouse, airport, vehicle)</span>
          <input className="input" value={locText} onChange={(e) => setEdit({ id: e.target.value ? '' : locId, text: e.target.value })} placeholder="e.g. Guwahati transit hub" /></label>
        {notAllowed && <p className="text-sm text-red-600">This is the destination. Select “{ARRIVED}” in New status to use it.</p>}
        <label className="block"><span className="label">Remarks</span>
          <input className="input" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. Truck AS01 1234, unloaded at bay 3" /></label>
        {error && <p className="whitespace-pre-line text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy || notAllowed || (!changing && !moved)} onClick={save}>{busy ? 'Updating…' : many ? `Update ${list.length} bags & bookings` : 'Update bag & bookings'}</button>
        </div>
      </div>
    </div>
  )
}