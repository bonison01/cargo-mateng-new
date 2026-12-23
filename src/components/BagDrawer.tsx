// /home/claude/cargoflow/src/components/BagDrawer.tsx
// Pop-up panel for one bag (opened from the Bags list): details, bookings inside, add / remove bookings.
// A booking with several boxes can have only some of its boxes in this bag ("box 2 of 3").
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Camera, ExternalLink, Lock, MapPin, Plus, Printer, Search, StickyNote, Trash2, Truck, Unlock } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate, fmtDateTime } from '../lib/charges'
import type { Bag, Shipment } from '../lib/types'
import { Spinner, StatusBadge } from './ui'
import { Drawer } from './settings-ui'
import CameraScanner from './CameraScanner'
import BagStatusModal from './BagStatusModal'
import BoxPicker from './BoxPicker'
import { boxesText, loadBagItems, loadBoxSpots, type BoxSpot, type InBag } from '../lib/bagBoxes'
import { BAG_STYLE } from '../pages/Bags'

type Item = Pick<Shipment, 'id' | 'awb_number' | 'booking_date' | 'receiver_name' | 'receiver_phone' | 'receiver_city' | 'receiver_pincode' | 'pieces' | 'actual_weight' | 'status'>
type BagItem = InBag<Item>
const ITEM_COLS = 'id, awb_number, booking_date, receiver_name, receiver_phone, receiver_city, receiver_pincode, pieces, actual_weight, status'

export default function BagDrawer({ bagId, locName, onClose, onChanged, from }: {
  bagId: string; locName: (id: string | null) => string; onClose: () => void; onChanged: () => void
  /** Opened from a booking on Shipments: the full bag page then offers a way back to that booking. */
  from?: { id: string; awb: string }
}) {
  const { hasJob } = useAuth()
  const canEdit = hasJob('operations', 'booking')
  const [bag, setBag] = useState<Bag | null>(null)
  const [items, setItems] = useState<BagItem[] | null>(null)
  const [awb, setAwb] = useState('')
  const [move, setMove] = useState(false)
  const [camera, setCamera] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState<'scan' | 'pick' | null>(null)
  const [pool, setPool] = useState<Item[]>([])
  const [poolQ, setPoolQ] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [spots, setSpots] = useState<Record<string, BoxSpot[]>>({})
  const [choice, setChoice] = useState<Record<string, number[] | null>>({})
  const [moving, setMoving] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const changed = useRef(false)

  const load = useCallback(async () => {
    const [{ data: b }, s] = await Promise.all([
      supabase.from('bags').select('*').eq('id', bagId).single(),
      loadBagItems<Item>([bagId], ITEM_COLS),
    ])
    setBag(b as Bag); setItems(s)
  }, [bagId])
  useEffect(() => { load() }, [load])
  const touched = () => { changed.current = true; load() }
  const close = () => { if (changed.current) onChanged(); onClose() }

  const loadPool = useCallback(async () => {
    let qb = supabase.from('shipments').select(ITEM_COLS).is('bag_id', null).not('status', 'in', '("Delivered","Cancelled","RTO")')
      .order('created_at', { ascending: false }).limit(100)
    const t = poolQ.trim().replace(/[%,()]/g, '')
    if (t) qb = qb.or(['awb_number', 'receiver_name', 'receiver_city', 'receiver_pincode', 'receiver_phone'].map((c) => `${c}.ilike.%${t}%`).join(','))
    const { data } = await qb
    setPool((data as Item[]) ?? [])
  }, [poolQ])
  useEffect(() => { if (adding === 'pick') { const t = setTimeout(loadPool, 200); return () => clearTimeout(t) } }, [adding, loadPool])

  // Picked bookings with more than one box: ask all boxes or which ones.
  useEffect(() => {
    const need = pool.filter((s) => picked.includes(s.id) && s.pieces > 1 && !spots[s.id])
    if (need.length) loadBoxSpots(need.map((s) => ({ id: s.id, pieces: s.pieces, bag_id: null }))).then((m) => setSpots((o) => ({ ...o, ...m })))
  }, [picked, pool, spots])

  async function addCode(code: string) {
    code = code.trim(); if (!code) return
    setBusy(true)
    const { data, error } = await supabase.rpc('add_to_bag', { p_bag: bagId, p_awb: code, p_move: move })
    setBusy(false)
    if (error) setMsg({ ok: false, text: error.message })
    else {
      const r = data as { awb_number: string; receiver: string; city: string; pieces: number; total_pieces: number; boxes: number[] | null }
      const which = r.total_pieces > 1 && r.boxes && r.boxes.length < r.total_pieces ? `box ${r.boxes.join(', ')} of ${r.total_pieces}` : `${r.pieces} box(es)`
      setMsg({ ok: true, text: `Added ${r.awb_number} · ${r.receiver}, ${r.city} · ${which}` }); setAwb(''); touched()
    }
    input.current?.focus()
  }
  const submit = (e: FormEvent) => { e.preventDefault(); addCode(awb) }

  async function addPicked() {
    setBusy(true)
    let ok = 0; const bad: string[] = []
    for (const sid of picked) {
      const s = pool.find((x) => x.id === sid); if (!s) continue
      const pick = choice[sid] ?? null
      if (pick && !pick.length) { bad.push(`${s.awb_number}: pick at least one box`); continue }
      const { error } = await supabase.rpc('add_boxes_to_bag', { p_bag: bagId, p_shipment: sid, p_pieces: pick, p_move: !!pick })
      if (error) bad.push(`${s.awb_number}: ${error.message}`); else ok++
    }
    setBusy(false); setPicked([]); setChoice({}); setSpots({})
    setMsg(bad.length ? { ok: false, text: `Added ${ok}. Not added: ${bad.join('; ')}` } : { ok: true, text: `Added ${ok} booking(s).` })
    touched(); loadPool()
  }

  async function remove(s: BagItem) {
    const { error } = await supabase.rpc('remove_boxes_from_bag', { p_shipment: s.id, p_bag: bagId, p_pieces: null })
    if (error) setMsg({ ok: false, text: error.message })
    else { setMsg({ ok: true, text: `Removed ${s.awb_number}${s.boxes_here < s.total_boxes ? ` (${boxesText({ boxes: s.boxes_here, piece_nos: s.piece_nos, total_boxes: s.total_boxes })})` : ''} from this bag. It's back in "To bag".` }); touched() }
  }

  async function saveNote() {
    const { error } = await supabase.from('bags').update({ notes: note?.trim() || null }).eq('id', bagId)
    if (error) setMsg({ ok: false, text: error.message }); else { setNote(null); touched() }
  }

  async function reopen() {
    const { error } = await supabase.rpc('update_bag_status', { p_bag: bagId, p_status: 'Open', p_location_id: null, p_location: null, p_remarks: 'Reopened to change bookings' })
    if (error) setMsg({ ok: false, text: error.message }); else { setMsg({ ok: true, text: 'Bag reopened. You can add or remove bookings now.' }); touched() }
  }

  if (!bag || !items) return <Drawer title="Bag" onClose={close} width="max-w-2xl"><Spinner /></Drawer>
  const open = bag.status === 'Open'
  const boxes = items.reduce((a, s) => a + s.boxes_here, 0)
  const kg = items.reduce((a, s) => a + s.weight_here, 0)

  return (
    <Drawer title={bag.bag_code} subtitle={`${locName(bag.location_id) || '—'} → ${bag.destination || 'No destination'} · created ${fmtDateTime(bag.created_at)}`}
      onClose={close} width="max-w-2xl"
      footer={<>
        <Link to={from ? `/bags/${bag.id}?from=${from.id}&awb=${encodeURIComponent(from.awb)}` : `/bags/${bag.id}`} className="btn-ghost mr-auto"><ExternalLink size={16} /> Full page</Link>
        <button className="btn-ghost" onClick={() => window.open(`/bags/print?mode=both&ids=${bag.id}`, '_blank')}><Printer size={16} /> Print</button>
        {canEdit && <button className="btn-primary" onClick={() => setMoving(true)}><Truck size={16} /> Update status</button>}
      </>}>

      {/* summary */}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${BAG_STYLE[bag.status]}`}>{bag.status}</span>
        {bag.current_location && <span className="inline-flex items-center gap-1 text-slate-500"><MapPin size={13} /> {bag.current_location}</span>}
        {bag.seal_no && <span className="text-slate-500">· Seal {bag.seal_no}</span>}
        {bag.vehicle_no && <span className="text-slate-500">· {bag.vehicle_no}</span>}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {[['Bookings', items.length], ['Boxes', boxes], ['Weight', `${bag.weight_kg ?? kg.toFixed(1)} kg`]].map(([l, v]) => (
          <div key={l as string} className="rounded-xl bg-slate-50 p-3"><div className="text-xs uppercase text-slate-500">{l}</div><div className="text-xl font-bold">{v}</div></div>
        ))}
      </div>

      {/* note */}
      {note === null ? (
        <button disabled={!canEdit} onClick={() => setNote(bag.notes ?? '')}
          className={`flex w-full items-start gap-2 rounded-xl px-3 py-2 text-left text-sm ${bag.notes ? 'bg-amber-50 text-amber-900' : 'border border-dashed border-slate-200 text-slate-400'} enabled:hover:ring-1 enabled:hover:ring-amber-300`}>
          <StickyNote size={15} className="mt-0.5 shrink-0" /> {bag.notes || (canEdit ? 'Add a note' : 'No note')}
        </button>
      ) : (
        <div className="flex gap-2">
          <input className="input" autoFocus value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveNote()} placeholder="e.g. Fragile, keep upright" />
          <button className="btn-ghost btn-sm" onClick={() => setNote(null)}>Cancel</button>
          <button className="btn-primary btn-sm" onClick={saveNote}>Save</button>
        </div>
      )}

      {msg && <p className={`rounded-lg p-3 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>{msg.text}</p>}

      {/* add bookings */}
      {canEdit && (open ? (
        <div className="rounded-xl border border-slate-200">
          <div className="flex border-b border-slate-200 text-sm">
            {([['scan', 'Scan / type AWB'], ['pick', 'Choose bookings']] as const).map(([k, l]) => (
              <button key={k} onClick={() => setAdding(adding === k ? null : k)}
                className={`flex flex-1 items-center justify-center gap-1.5 px-3 py-2.5 font-medium ${adding === k ? 'border-b-2 border-brand-600 text-brand-700' : 'text-slate-600 hover:bg-slate-50'}`}>
                {k === 'scan' ? <Plus size={15} /> : <Search size={15} />} {l}
              </button>
            ))}
          </div>
          {adding === 'scan' && (
            <form onSubmit={submit} className="space-y-2 p-3">
              <div className="flex gap-2">
                <input ref={input} autoFocus className="input flex-1 font-mono" placeholder="Scan a box label (adds that box) or AWB (adds all boxes)" value={awb} onChange={(e) => setAwb(e.target.value)} />
                <button className="btn-primary" disabled={busy || !awb.trim()}>Add</button>
                <button type="button" className={`btn ${camera ? 'bg-ink text-white' : 'btn-ghost'}`} onClick={() => setCamera(!camera)} title="Camera"><Camera size={16} /></button>
              </div>
              {camera && <CameraScanner onCode={addCode} onClose={() => setCamera(false)} />}
              <label className="flex items-center gap-2 text-xs text-slate-500"><input type="checkbox" checked={move} onChange={(e) => setMove(e.target.checked)} /> Move it here if it's already in another open bag</label>
            </form>
          )}
          {adding === 'pick' && (
            <div className="space-y-2 p-3">
              <div className="flex gap-2">
                <input className="input flex-1" placeholder="Filter: AWB, receiver, city, PIN, phone" value={poolQ} onChange={(e) => setPoolQ(e.target.value)} />
                {bag.destination && <button className="btn-ghost btn-sm whitespace-nowrap" onClick={() => setPoolQ(bag.destination!.split(/[\s,]+/)[0])}>Match “{bag.destination.split(/[\s,]+/)[0]}”</button>}
              </div>
              <div className="max-h-64 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200">
                {pool.map((s) => (
                  <label key={s.id} className={`flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-slate-50 ${picked.includes(s.id) ? 'bg-brand-50' : ''}`}>
                    <input type="checkbox" checked={picked.includes(s.id)} onChange={() => setPicked(picked.includes(s.id) ? picked.filter((x) => x !== s.id) : [...picked, s.id])} />
                    <div className="min-w-0 flex-1"><span className="font-mono">{s.awb_number}</span> · {s.receiver_name}
                      <div className="truncate text-xs text-slate-500">{s.receiver_city} {s.receiver_pincode} · {s.pieces} box · {s.actual_weight} kg</div>
                      {picked.includes(s.id) && s.pieces > 1 && spots[s.id] && (
                        <div className="mt-1.5" onClick={(e) => e.preventDefault()}>
                          <BoxPicker compact awb={s.awb_number} spots={spots[s.id]} target={bagId} value={choice[s.id] ?? null} onChange={(v) => setChoice((c) => ({ ...c, [s.id]: v }))} />
                        </div>
                      )}</div>
                  </label>
                ))}
                {!pool.length && <p className="p-4 text-center text-sm text-slate-400">No bookings waiting for a bag match.</p>}
              </div>
              <div className="flex justify-end"><button className="btn-primary btn-sm" disabled={!picked.length || busy} onClick={addPicked}>{busy ? 'Adding…' : `Add ${picked.length || ''} to bag`}</button></div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
          <Lock size={15} className="shrink-0" />
          <span className="flex-1">Bookings can only be added or removed while the bag is Open.</span>
          {bag.status === 'Sealed' && <button className="btn-ghost btn-sm" onClick={reopen}><Unlock size={14} /> Reopen bag</button>}
        </div>
      ))}

      {/* bookings in the bag */}
      <div>
        <div className="mb-2 text-sm font-semibold text-slate-600">Bookings in this bag ({items.length})</div>
        {!items.length ? <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-400">No bookings yet.{canEdit && open && ' Scan or choose bookings above.'}</p> : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {items.map((s, i) => (
              <li key={s.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="w-5 text-xs text-slate-400">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 text-sm"><Link to={`/shipments/${s.id}`} className="font-mono font-medium text-brand-700 hover:underline">{s.awb_number}</Link><span className="truncate">{s.receiver_name}</span></div>
                  <div className="truncate text-xs text-slate-500">{s.receiver_city} {s.receiver_pincode} · {s.boxes_here < s.total_boxes
                    ? <b className="font-semibold text-violet-700">{boxesText({ boxes: s.boxes_here, piece_nos: s.piece_nos, total_boxes: s.total_boxes })}</b>
                    : `${s.pieces} box`} · {s.weight_here} kg · {fmtDate(s.booking_date)}</div>
                </div>
                <StatusBadge status={s.status} />
                {canEdit && open && <button className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Remove from bag" onClick={() => remove(s)}><Trash2 size={16} /></button>}
              </li>
            ))}
          </ul>
        )}
      </div>

      {moving && <BagStatusModal bag={bag} onClose={() => setMoving(false)} onSaved={(m) => { setMoving(false); setMsg({ ok: true, text: m }); touched() }} />}
    </Drawer>
  )
}