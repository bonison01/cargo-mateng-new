// /home/claude/cargoflow/src/pages/Bags.tsx
import { Ic } from '../components/icons'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDateTime } from '../lib/charges'
import { BAG_STATUSES, type BagSummary } from '../lib/types'
import { Spinner } from '../components/ui'
import BagStatusModal from '../components/BagStatusModal'

export const BAG_STYLE: Record<string, string> = {
  Open: 'bg-sky-100 text-sky-700', Sealed: 'bg-violet-100 text-violet-700', Dispatched: 'bg-blue-100 text-blue-700',
  'In Transit': 'bg-indigo-100 text-indigo-700', 'Arrived at Warehouse': 'bg-amber-100 text-amber-800',
  'Out for Delivery': 'bg-fuchsia-100 text-fuchsia-700', Received: 'bg-emerald-100 text-emerald-700', Closed: 'bg-slate-200 text-slate-600',
}

export default function Bags() {
  const { hasJob, myLocations } = useAuth()
  const nav = useNavigate()
  const [rows, setRows] = useState<BagSummary[] | null>(null)
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)
  const [dest, setDest] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [moving, setMoving] = useState<BagSummary | null>(null)
  const [toast, setToast] = useState('')
  const canEdit = hasJob('operations', 'booking')

  const load = useCallback(async () => {
    let qb = supabase.from('bag_summary').select('*').order('created_at', { ascending: false }).limit(200)
    if (status) qb = qb.eq('status', status)
    const t = q.trim().replace(/[%,()]/g, '')
    if (t) qb = qb.or(`bag_code.ilike.%${t}%,destination.ilike.%${t}%,seal_no.ilike.%${t}%`)
    const { data } = await qb
    setRows((data as BagSummary[]) ?? [])
  }, [status, q])
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t) }, [load])

  async function create() {
    setError('')
    const { data, error } = await supabase.from('bags').insert({ destination: dest || null, notes: notes || null }).select('id').single()
    if (error) return setError(error.message)
    nav(`/bags/${data.id}`)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Bags</h1>
          <p className="text-sm text-slate-500">A bag groups the parcels of many bookings under one bag code. Adding a booking here shows the bag code on that shipment.</p>
        </div>
        {canEdit && <button className="btn-primary" onClick={() => setCreating(!creating)}><Ic.Plus /> New bag</button>}
      </div>

      {creating && (
        <div className="card flex flex-wrap items-end gap-3 p-4">
          <label className="block flex-1"><span className="label">Destination hub / city / PIN</span>
            <input className="input" autoFocus value={dest} onChange={(e) => setDest(e.target.value)} placeholder="e.g. Imphal Hub 795001" /></label>
          <label className="block flex-1"><span className="label">Notes</span><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
          <button className="btn-primary" onClick={create}>Generate bag code</button>
          {error && <p className="w-full text-sm text-red-600">{error}</p>}
        </div>
      )}

      {toast && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">✓ {toast}</p>}
      {moving && <BagStatusModal bag={moving} onClose={() => setMoving(null)} onSaved={(m) => { setMoving(null); setToast(m); load() }} />}
      <div className="card flex flex-wrap gap-3 p-4">
        <input className="input max-w-sm" placeholder="Search bag code, destination, seal no." value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex flex-wrap gap-1">
          {['', ...BAG_STATUSES].map((s) => (
            <button key={s} className={`btn btn-sm ${status === s ? 'bg-ink text-white' : 'btn-ghost'}`} onClick={() => setStatus(s)}>{s || 'All'}</button>
          ))}
        </div>
      </div>

      <div className="card overflow-x-auto">
        {!rows ? <Spinner /> : (
          <table className="w-full min-w-[760px]">
            <thead className="bg-slate-50"><tr>
              <th className="th">Bag code</th>{hasJob('dockets') && <th className="th">Docket</th>}<th className="th">From</th><th className="th">Destination</th><th className="th text-right">Bookings</th>
              <th className="th text-right">Boxes</th><th className="th text-right">Weight</th><th className="th">Status · location</th><th className="th">Updated</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((b) => (
                <tr key={b.id} className="cursor-pointer hover:bg-slate-50" onClick={() => nav(`/bags/${b.id}`)}>
                  <td className="td"><Link to={`/bags/${b.id}`} className="font-mono font-semibold text-brand-600">{b.bag_code}</Link>{b.seal_no && <div className="text-xs text-slate-400">Seal {b.seal_no}</div>}</td>
                  {hasJob('dockets') && <td className="td" onClick={(e) => e.stopPropagation()}>{b.docket_no ? <Link to={`/dockets/${b.docket_id}`} className="rounded bg-amber-50 px-1.5 py-0.5 font-mono text-xs text-amber-800 hover:underline">{b.docket_no}</Link> : <span className="text-xs text-slate-300">—</span>}</td>}
                  <td className="td">{myLocations.find((l) => l.id === b.location_id)?.name ?? '—'}</td>
                  <td className="td">{b.destination || '—'}</td>
                  <td className="td text-right font-medium">{b.bookings}</td>
                  <td className="td text-right">{b.pieces}</td>
                  <td className="td text-right">{b.weight_kg ?? b.contents_weight} kg</td>
                  <td className="td" onClick={(e) => e.stopPropagation()}>
                    <button disabled={!canEdit} onClick={() => setMoving(b)} title={canEdit ? 'Update status' : ''}
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${BAG_STYLE[b.status]} ${canEdit ? 'hover:ring-2 hover:ring-brand-300' : ''}`}>{b.status}{canEdit && <Ic.Edit className="ml-1 h-3 w-3" />}</button>
                    {b.current_location && <div className="mt-0.5 text-xs text-slate-500"><Ic.Pin /> {b.current_location}</div>}
                  </td>
                  <td className="td text-xs text-slate-500">{fmtDateTime(b.updated_at)}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={9} className="p-10 text-center text-sm text-slate-400">No bags yet.</td></tr>}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}