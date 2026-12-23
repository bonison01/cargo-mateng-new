// /home/claude/cargoflow/src/pages/BagDetail.tsx
import { Ic } from '../components/icons'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate, fmtDateTime } from '../lib/charges'
import type { Bag, BagEvent, Docket, Shipment } from '../lib/types'
import { Barcode, Spinner, StatusBadge } from '../components/ui'
import { BAG_STYLE } from './Bags'
import CameraScanner from '../components/CameraScanner'
import BagStatusModal from '../components/BagStatusModal'
import BoxPicker from '../components/BoxPicker'
import { boxesText, loadBagItems, loadBoxSpots, type BoxSpot, type InBag } from '../lib/bagBoxes'


export default function BagDetail() {
  const { id } = useParams()
  const [qs] = useSearchParams()
  const fromId = qs.get('from'), fromAwb = qs.get('awb') // opened from a booking on Shipments
  const { hasJob, myLocations } = useAuth()
  const [bag, setBag] = useState<Bag | null>(null)
  const [items, setItems] = useState<InBag<Shipment>[]>([])
  const [spots, setSpots] = useState<Record<string, BoxSpot[]>>({})
  const [choice, setChoice] = useState<Record<string, number[] | null>>({})
  const [awb, setAwb] = useState('')
  const [move, setMove] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [meta, setMeta] = useState({ destination: '', seal_no: '', vehicle_no: '', weight_kg: '', notes: '' })
  const input = useRef<HTMLInputElement>(null)
  const [camera, setCamera] = useState(false)
  const [events, setEvents] = useState<BagEvent[]>([])
  const [moving, setMoving] = useState(false)
  const [dockets, setDockets] = useState<Docket[]>([])
  const [tab, setTab] = useState<'scan' | 'pick'>('scan')
  const [pool, setPool] = useState<Shipment[]>([])
  const [poolQ, setPoolQ] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [log, setLog] = useState<{ ok: boolean; text: string }[]>([])
  const canEdit = hasJob('operations', 'booking')

  const load = useCallback(async () => {
    const [{ data: b }, s, { data: ev }] = await Promise.all([
      supabase.from('bags').select('*').eq('id', id).single(),
      loadBagItems<Shipment>([id!], '*'),
      supabase.from('bag_events').select('*').eq('bag_id', id).order('created_at', { ascending: false }),
    ])
    setEvents((ev as BagEvent[]) ?? [])
    const did = (b as Bag | null)?.docket_id
    supabase.from('dockets').select('*').or(`status.in.(Open,Billed)${did ? `,id.eq.${did}` : ''}`).order('docket_date', { ascending: false }).limit(50)
      .then(({ data }) => setDockets((data as Docket[]) ?? []))
    const bg = b as Bag
    setBag(bg); setItems(s)
    if (bg) setMeta({ destination: bg.destination ?? '', seal_no: bg.seal_no ?? '', vehicle_no: bg.vehicle_no ?? '', weight_kg: bg.weight_kg?.toString() ?? '', notes: bg.notes ?? '' })
  }, [id])
  useEffect(() => { load() }, [load])

  async function addCode(code: string) {
    code = code.trim()
    if (!code) return
    setBusy(true)
    const { data, error } = await supabase.rpc('add_to_bag', { p_bag: id, p_awb: code, p_move: move })
    setBusy(false)
    const entry = error
      ? { ok: false, text: error.message }
      : (() => {
          const r = data as { awb_number: string; receiver: string; city: string; pieces: number; total_pieces: number; boxes: number[] | null }
          const which = r.total_pieces > 1 && r.boxes && r.boxes.length < r.total_pieces ? `box ${r.boxes.join(', ')} of ${r.total_pieces}` : `${r.pieces} box(es)`
          return { ok: true, text: `Added ${r.awb_number} · ${r.receiver}, ${r.city} · ${which}` }
        })()
    setMsg(entry); setLog((l) => [entry, ...l].slice(0, 30))
    if (!error) { setAwb(''); load(); loadPool() }
    input.current?.focus()
  }
  const add = (e: FormEvent) => { e.preventDefault(); addCode(awb) }

  const loadPool = useCallback(async () => {
    let qb = supabase.from('shipments').select('*').is('bag_id', null).not('status', 'in', '("Delivered","Cancelled","RTO")')
      .order('created_at', { ascending: false }).limit(100)
    const t = poolQ.trim().replace(/[%,()]/g, '')
    if (t) qb = qb.or(['awb_number', 'receiver_name', 'receiver_city', 'receiver_pincode', 'receiver_phone', 'sender_name', 'sender_city'].map((c) => `${c}.ilike.%${t}%`).join(','))
    const { data } = await qb
    setPool((data as Shipment[]) ?? [])
  }, [poolQ])
  useEffect(() => { if (tab === 'pick') { const t = setTimeout(loadPool, 200); return () => clearTimeout(t) } }, [tab, loadPool])

  // Picked bookings with more than one box: ask all boxes or which ones.
  useEffect(() => {
    const need = pool.filter((s) => picked.includes(s.id) && s.pieces > 1 && !spots[s.id])
    if (need.length) loadBoxSpots(need.map((s) => ({ id: s.id, pieces: s.pieces, bag_id: null }))).then((m) => setSpots((o) => ({ ...o, ...m })))
  }, [picked, pool, spots])
  const multiPicked = pool.filter((s) => picked.includes(s.id) && s.pieces > 1)

  async function addPicked() {
    setBusy(true)
    const out: { ok: boolean; text: string }[] = []
    for (const sid of picked) {
      const s = pool.find((x) => x.id === sid)
      if (!s) continue
      const pick = choice[sid] ?? null
      if (pick && !pick.length) { out.push({ ok: false, text: `${s.awb_number}: pick at least one box` }); continue }
      const { error } = await supabase.rpc('add_boxes_to_bag', { p_bag: id, p_shipment: sid, p_pieces: pick, p_move: !!pick })
      out.push(error ? { ok: false, text: `${s.awb_number}: ${error.message}` } : { ok: true, text: `Added ${s.awb_number}${pick ? ` (box ${pick.join(', ')})` : ''}` })
    }
    setBusy(false); setPicked([]); setChoice({}); setSpots({}); setLog((l) => [...out, ...l].slice(0, 30)); load(); loadPool()
  }

  async function remove(s: InBag<Shipment>) {
    const { error } = await supabase.rpc('remove_boxes_from_bag', { p_shipment: s.id, p_bag: id, p_pieces: null })
    if (error) setMsg({ ok: false, text: error.message }); else load()
  }

  async function saveMeta(extra: Partial<Bag> = {}) {
    const { error } = await supabase.from('bags').update({
      destination: meta.destination || null, seal_no: meta.seal_no || null, vehicle_no: meta.vehicle_no || null,
      weight_kg: meta.weight_kg ? Number(meta.weight_kg) : null, notes: meta.notes.trim() || null, ...extra,
    }).eq('id', id)
    if (error) setMsg({ ok: false, text: error.message }); else { setMsg(null); load() }
  }


  if (!bag) return <Spinner />
  const open = bag.status === 'Open'
  const boxes = items.reduce((a, s) => a + s.boxes_here, 0)
  const weight = items.reduce((a, s) => a + s.weight_here, 0)

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="no-print flex flex-wrap items-center gap-x-4 gap-y-1">
        {fromId && <Link to="/shipments" state={{ restore: true, focus: fromId }} className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2.5 py-1 text-sm font-medium text-brand-700 hover:bg-brand-100">← Back to Shipments {fromAwb && <span className="text-brand-600/80">(booking <span className="font-mono">{fromAwb}</span>)</span>}</Link>}
        {fromId && <Link to={`/shipments/${fromId}`} className="text-sm text-slate-500">Open booking</Link>}
        <Link to="/bags" className="text-sm text-slate-500">{fromId ? 'All bags' : '← All bags'}</Link>
      </div>

      <div className="card flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <div className="text-xs uppercase tracking-wide text-slate-500">Bag code</div>
          <div className="font-mono text-2xl font-bold">{bag.bag_code}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-500">
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${BAG_STYLE[bag.status]}`}>{bag.status}</span>
            {myLocations.find((l) => l.id === bag.location_id)?.name ?? ''} → {bag.destination || '—'}
            {bag.current_location && <> · now at <b>{bag.current_location}</b></>} · created {fmtDateTime(bag.created_at)}
          </div>
          {bag.notes && <div className="mt-2 inline-flex max-w-xl items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-1 text-sm text-amber-900"><Ic.Note /> {bag.notes}</div>}
        </div>
        <Barcode value={bag.bag_code} height={45} />
        <div className="no-print flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={() => window.print()}><Ic.Print /> Bag manifest</button>
          {canEdit && <button className="btn-primary" onClick={() => setMoving(true)}><Ic.Pin /> Update status / location</button>}
        </div>
      </div>

      {hasJob('dockets') && <div className="no-print card flex flex-wrap items-center gap-3 p-4">
        <span className="text-sm font-medium">Carrier docket</span>
        <select className="input w-auto min-w-64" value={bag.docket_id ?? ''}
          onChange={async (e) => {
            const { error } = await supabase.rpc('assign_bag_docket', { p_bag: bag.id, p_docket: e.target.value || null })
            setMsg(error ? { ok: false, text: error.message } : { ok: true, text: e.target.value ? 'Bag added to docket.' : 'Bag removed from docket.' }); load()
          }}>
          <option value="">— Not under a docket —</option>
          {dockets.map((d) => <option key={d.id} value={d.id} disabled={d.status === 'Paid' && d.id !== bag.docket_id}>{d.docket_no} · {d.carrier} ({d.status})</option>)}
        </select>
        {bag.docket_id && <Link to={`/dockets/${bag.docket_id}`} className="text-sm text-brand-600 hover:underline">Open docket →</Link>}
        <span className="text-xs text-slate-500">Pick another docket to move this bag.</span>
      </div>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="card p-4"><div className="text-xs uppercase text-slate-500">Bookings</div><div className="text-xl font-bold">{items.length}</div></div>
        <div className="card p-4"><div className="text-xs uppercase text-slate-500">Boxes</div><div className="text-xl font-bold">{boxes}</div></div>
        <div className="card p-4"><div className="text-xs uppercase text-slate-500">Contents weight</div><div className="text-xl font-bold">{weight.toFixed(2)} kg</div></div>
        <div className="card p-4"><div className="text-xs uppercase text-slate-500">Bag weight</div><div className="text-xl font-bold">{bag.weight_kg ?? '—'} kg</div></div>
      </div>

      {canEdit && (
        <div className="no-print card grid gap-3 p-4 sm:grid-cols-5">
          <label className="block sm:col-span-2"><span className="label">Destination</span><input className="input" value={meta.destination} onChange={(e) => setMeta({ ...meta, destination: e.target.value })} /></label>
          <label className="block"><span className="label">Seal no.</span><input className="input" value={meta.seal_no} onChange={(e) => setMeta({ ...meta, seal_no: e.target.value })} /></label>
          <label className="block"><span className="label">Vehicle / flight no.</span><input className="input" value={meta.vehicle_no} onChange={(e) => setMeta({ ...meta, vehicle_no: e.target.value })} /></label>
          <label className="block"><span className="label">Bag weight (kg)</span>
            <div className="flex gap-2"><input className="input" type="number" min={0} step="0.01" value={meta.weight_kg} onChange={(e) => setMeta({ ...meta, weight_kg: e.target.value })} />
              <button className="btn-ghost btn-sm" onClick={() => saveMeta()}>Save</button></div></label>
          <label className="block sm:col-span-5"><span className="label">Bag note</span>
            <div className="flex gap-2"><input className="input" value={meta.notes} placeholder="e.g. Fragile, keep upright" onChange={(e) => setMeta({ ...meta, notes: e.target.value })} />
              <button className="btn-ghost btn-sm" onClick={() => saveMeta()}>Save</button></div></label>
        </div>
      )}
      {!canEdit && bag.notes && <div className="card p-4 text-sm"><span className="label">Bag note</span>{bag.notes}</div>}

      {canEdit && open && (
        <div className="no-print card overflow-hidden">
          <div className="flex border-b border-slate-200">
            {([['scan', 'Scan / type AWB'], ['pick', 'Choose from shipments without a bag']] as const).map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)} className={`flex-1 px-4 py-3 text-sm font-medium ${tab === k ? 'border-b-2 border-brand-600 text-brand-700' : 'text-slate-500 hover:bg-slate-50'}`}>{l}</button>
            ))}
          </div>
          {tab === 'scan' ? (
            <form onSubmit={add} className="space-y-3 p-4">
              <div className="flex gap-2">
                <input ref={input} className="input flex-1 font-mono text-lg" autoFocus placeholder="Scan a box label (adds that box) or the AWB (adds all its boxes), then Enter"
                  value={awb} onChange={(e) => setAwb(e.target.value)} />
                <button className="btn-primary" disabled={busy}><Ic.Plus /> Add</button>
                <button type="button" className={`btn ${camera ? 'bg-ink text-white' : 'btn-ghost'}`} onClick={() => setCamera(!camera)}><Ic.Camera /> Camera</button>
              </div>
              {camera && <CameraScanner onCode={addCode} onClose={() => setCamera(false)} />}
              <label className="flex items-center gap-2 text-xs text-slate-500"><input type="checkbox" checked={move} onChange={(e) => setMove(e.target.checked)} /> Move it here if it's already in another open bag</label>
            </form>
          ) : (
            <div className="space-y-3 p-4">
              <div className="flex flex-wrap gap-2">
                <input className="input max-w-sm flex-1" placeholder="Filter by AWB, receiver, city, PIN, phone…" value={poolQ} onChange={(e) => setPoolQ(e.target.value)} />
                {bag.destination && <button className="btn-ghost btn-sm" onClick={() => setPoolQ(bag.destination!.split(/[\s,]+/)[0])}>Match “{bag.destination.split(/[\s,]+/)[0]}”</button>}
                <button className="btn-primary ml-auto" disabled={!picked.length || busy} onClick={addPicked}>{busy ? 'Adding…' : `Add selected (${picked.length})`}</button>
              </div>
              <div className="max-h-80 overflow-auto rounded-lg border border-slate-200">
                <table className="w-full">
                  <thead className="sticky top-0 bg-slate-50"><tr>
                    <th className="th w-8"><input type="checkbox" checked={pool.length > 0 && picked.length === pool.length} onChange={() => setPicked(picked.length === pool.length ? [] : pool.map((p) => p.id))} /></th>
                    <th className="th">AWB</th><th className="th">Receiver</th><th className="th">Destination</th><th className="th text-right">Boxes</th><th className="th">Status</th>
                  </tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {pool.map((s) => (
                      <tr key={s.id} className={`cursor-pointer hover:bg-slate-50 ${picked.includes(s.id) ? 'bg-brand-50' : ''}`}
                        onClick={() => setPicked(picked.includes(s.id) ? picked.filter((x) => x !== s.id) : [...picked, s.id])}>
                        <td className="td"><input type="checkbox" readOnly checked={picked.includes(s.id)} /></td>
                        <td className="td font-mono">{s.awb_number}<div className="text-[11px] text-slate-400">{fmtDate(s.booking_date)}</div></td>
                        <td className="td">{s.receiver_name}</td>
                        <td className="td">{s.receiver_city} – {s.receiver_pincode}</td>
                        <td className="td text-right">{s.pieces}</td>
                        <td className="td"><StatusBadge status={s.status} /></td>
                      </tr>
                    ))}
                    {!pool.length && <tr><td colSpan={6} className="p-6 text-center text-sm text-slate-400">No un-bagged shipments match.</td></tr>}
                  </tbody>
                </table>
              </div>
              {multiPicked.length > 0 && (
                <div className="space-y-2">
                  {multiPicked.map((s) => spots[s.id] && (
                    <BoxPicker key={s.id} awb={s.awb_number} spots={spots[s.id]} target={id!} targetCode={bag.bag_code}
                      value={choice[s.id] ?? null} onChange={(v) => setChoice((c) => ({ ...c, [s.id]: v }))} />
                  ))}
                </div>
              )}
            </div>
          )}
          {log.length > 0 && (
            <div className="max-h-32 overflow-auto border-t bg-slate-50 px-4 py-2 font-mono text-xs">
              {log.map((l, i) => <div key={i} className={l.ok ? 'text-emerald-700' : 'text-red-600'}>{l.ok ? '✓' : ''} {l.text}</div>)}
            </div>
          )}
        </div>
      )}

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[720px]">
          <thead className="bg-slate-50"><tr>
            <th className="th">#</th><th className="th">AWB</th><th className="th">Receiver</th><th className="th">Destination</th>
            <th className="th text-right">Boxes</th><th className="th text-right">Weight</th><th className="th">Status</th><th className="th no-print" />
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((s, i) => (
              <tr key={s.id}>
                <td className="td text-slate-400">{i + 1}</td>
                <td className="td font-mono"><Link to={`/shipments/${s.id}`} className="text-brand-600">{s.awb_number}</Link><div className="text-[11px] text-slate-400">{fmtDate(s.booking_date)}</div></td>
                <td className="td">{s.receiver_name}<div className="text-xs text-slate-500">{s.receiver_phone}</div></td>
                <td className="td">{s.receiver_city} – {s.receiver_pincode}</td>
                <td className="td text-right">{s.boxes_here < s.total_boxes
                  ? <><b>{s.boxes_here}</b><span className="text-slate-400"> / {s.total_boxes}</span><div className="text-[11px] font-medium text-violet-700">{boxesText({ boxes: s.boxes_here, piece_nos: s.piece_nos, total_boxes: s.total_boxes })}</div></>
                  : s.pieces}</td>
                <td className="td text-right">{s.weight_here} kg</td>
                <td className="td"><StatusBadge status={s.status} /></td>
                <td className="td no-print text-right">{canEdit && open && <button className="text-xs text-red-500" onClick={() => remove(s)}>Remove</button>}</td>
              </tr>
            ))}
            {!items.length && <tr><td colSpan={8} className="p-8 text-center text-sm text-slate-400">No bookings in this bag yet. Scan an AWB above.</td></tr>}
          </tbody>
        </table>
      </div>
      {events.length > 0 && (
        <div className="card p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-600">Bag movement history</h2>
          <ol className="relative ml-2 border-l-2 border-slate-200">
            {events.map((e, i) => (
              <li key={e.id} className="mb-4 ml-5">
                <span className={`absolute -left-[7px] mt-1 h-3 w-3 rounded-full ${i === 0 ? 'bg-brand-600 ring-4 ring-brand-100' : 'bg-slate-300'}`} />
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${BAG_STYLE[e.status] ?? 'bg-slate-100'}`}>{e.status}</span>
                <span className="ml-2 text-xs text-slate-500">{fmtDateTime(e.created_at)}{e.location && ` · ${e.location}`}</span>
                {e.remarks && <div className="text-sm text-slate-700">{e.remarks}</div>}
              </li>
            ))}
          </ol>
        </div>
      )}
      {moving && <BagStatusModal bag={bag} onClose={() => setMoving(false)} onSaved={(m) => { setMoving(false); setMsg({ ok: true, text: m }); load() }} />}
      {msg && !open && <p className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</p>}
      <p className="hidden text-xs print:block">Seal {bag.seal_no || '—'} · Vehicle {bag.vehicle_no || '—'} · Printed {fmtDateTime(new Date().toISOString())} · Signature: ____________</p>
    </div>
  )
}