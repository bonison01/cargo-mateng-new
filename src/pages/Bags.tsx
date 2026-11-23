// /home/claude/cargoflow/src/pages/Bags.tsx
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, ChevronRight, MapPin, Package, Plus, Search, X } from 'lucide-react'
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
const NEXT: Record<string, string> = {
  Open: 'Seal', Sealed: 'Dispatch', Dispatched: 'In transit', 'In Transit': 'Arrived', 'Arrived at Warehouse': 'Out for delivery',
  'Out for Delivery': 'Received', Received: 'Close',
}

type Tab = 'all' | 'open' | 'sealed' | 'moving' | 'received' | 'closed'
const MOVING = ['Dispatched', 'In Transit', 'Arrived at Warehouse', 'Out for Delivery']
const TABS: { key: Tab; label: string; statuses: string[] }[] = [
  { key: 'all', label: 'All', statuses: [] },
  { key: 'open', label: 'Open', statuses: ['Open'] },
  { key: 'sealed', label: 'Sealed', statuses: ['Sealed'] },
  { key: 'moving', label: 'On the way', statuses: MOVING },
  { key: 'received', label: 'Received', statuses: ['Received'] },
  { key: 'closed', label: 'Closed', statuses: ['Closed'] },
]
const PAGE = 50
const COLS = 'id, bag_code, location_id, destination, status, seal_no, weight_kg, current_location, docket_id, docket_no, bookings, pieces, contents_weight, created_at, updated_at'

/** Eight small segments showing how far along the bag is. */
function Progress({ status }: { status: string }) {
  const i = BAG_STATUSES.indexOf(status as (typeof BAG_STATUSES)[number])
  return (
    <div className="flex gap-0.5" title={`Step ${i + 1} of ${BAG_STATUSES.length}`}>
      {BAG_STATUSES.map((s, k) => <span key={s} className={`h-1 flex-1 rounded-full ${k <= i ? (status === 'Received' || status === 'Closed' ? 'bg-emerald-500' : 'bg-brand-500') : 'bg-slate-200'}`} />)}
    </div>
  )
}

export default function Bags() {
  const { hasJob, myLocations } = useAuth()
  const nav = useNavigate()
  const [rows, setRows] = useState<BagSummary[] | null>(null)
  const [more, setMore] = useState(false)
  const [tab, setTab] = useState<Tab>('all')
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [loc, setLoc] = useState('')
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [creating, setCreating] = useState(false)
  const [moving, setMoving] = useState<BagSummary | null>(null)
  const [toast, setToast] = useState('')
  const canEdit = hasJob('operations', 'booking')
  const seeDockets = hasJob('dockets')
  const locName = (id: string | null) => myLocations.find((l) => l.id === id)?.name ?? '—'

  useEffect(() => { const t = setTimeout(() => setTerm(q.trim().replace(/[%,()"]/g, '')), 300); return () => clearTimeout(t) }, [q])

  const seq = useRef(0)
  const load = useCallback(async (append = false, offset = 0) => {
    const my = ++seq.current
    let qb = supabase.from('bag_summary').select(COLS).order('created_at', { ascending: false })
    const st = TABS.find((t) => t.key === tab)!.statuses
    if (st.length) qb = qb.in('status', st)
    if (term) qb = qb.or(`bag_code.ilike.%${term}%,destination.ilike.%${term}%,seal_no.ilike.%${term}%,current_location.ilike.%${term}%`)
    if (loc) qb = qb.eq('location_id', loc)
    const { data } = await qb.range(offset, offset + PAGE)
    if (my !== seq.current) return
    const list = (data as unknown as BagSummary[]) ?? []
    setMore(list.length > PAGE)
    setRows((prev) => (append && prev ? [...prev, ...list.slice(0, PAGE)] : list.slice(0, PAGE)))
  }, [tab, term, loc])

  const loadCounts = useCallback(async () => {
    const { data } = await supabase.rpc('bag_tab_counts', { p_search: term || null, p_loc: loc || null })
    if (data) setCounts(data as Record<string, number>)
  }, [term, loc])

  useEffect(() => { load() }, [load])
  useEffect(() => { loadCounts() }, [loadCounts])
  const reload = () => { load(); loadCounts() }
  const tabCount = (t: (typeof TABS)[number]) =>
    t.statuses.length ? t.statuses.reduce((a, s) => a + (counts[s] ?? 0), 0) : Object.values(counts).reduce((a, n) => a + n, 0)

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      {/* header */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">Bags</h1>
          <p className="truncate text-sm text-slate-500">Group bookings under one bag code. Bookings move with their bag until it is Received.</p>
        </div>
        {canEdit && <button className="btn-primary shrink-0" onClick={() => setCreating(true)}><Plus size={16} /> <span className="hidden sm:inline">New bag</span><span className="sm:hidden">New</span></button>}
      </div>

      {/* tabs */}
      <div className="-mx-4 flex gap-1 overflow-x-auto border-b border-slate-200 px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
        {TABS.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition ${tab === t.key ? 'border-ink text-ink' : 'border-transparent text-slate-500 hover:text-ink'}`}>
            {t.label}
            <span className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${tab === t.key ? 'bg-ink text-white' : 'bg-slate-100 text-slate-500'}`}>{tabCount(t)}</span>
          </button>
        ))}
      </div>

      {/* toolbar */}
      <div className="flex flex-wrap gap-2">
        <div className="relative w-full sm:w-auto sm:min-w-[260px] sm:flex-1">
          <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input h-10 pl-10 pr-9" placeholder="Search bag code, destination, seal, location…" value={q} onChange={(e) => setQ(e.target.value)} />
          {q && <button className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-ink" onClick={() => setQ('')}><X size={16} /></button>}
        </div>
        {myLocations.length > 1 && (
          <select className="input h-10 w-full sm:w-auto" value={loc} onChange={(e) => setLoc(e.target.value)}>
            <option value="">All locations</option>
            {myLocations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        )}
      </div>

      {toast && (
        <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span>✓ {toast}</span><button onClick={() => setToast('')}><X size={16} /></button>
        </div>
      )}

      <div className="card overflow-hidden">
        {!rows ? <div className="p-10"><Spinner /></div> : !rows.length ? (
          <div className="p-14 text-center">
            <Package size={36} className="mx-auto text-slate-300" />
            <div className="mt-3 font-medium">No bags here</div>
            <div className="text-sm text-slate-500">{term || tab !== 'all' ? 'Nothing matches this tab or search.' : 'Create a bag, then scan bookings into it.'}</div>
          </div>
        ) : (
          <>
            {/* desktop */}
            <table className="hidden w-full lg:table">
              <thead className="border-b border-slate-200 bg-slate-50/70">
                <tr className="text-left text-xs font-medium text-slate-500">
                  <th className="py-3 pl-5 pr-3">Bag</th>
                  <th className="px-3 py-3">Route</th>
                  <th className="px-3 py-3">Contents</th>
                  {seeDockets && <th className="px-3 py-3">Docket</th>}
                  <th className="w-64 px-3 py-3">Status</th>
                  <th className="w-32 px-3 py-3">Updated</th>
                  <th className="w-10 py-3 pr-5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((b) => (
                  <tr key={b.id} className="cursor-pointer transition hover:bg-slate-50"
                    onClick={(e) => { if (!(e.target as HTMLElement).closest('a, button')) nav(`/bags/${b.id}`) }}>
                    <td className="py-3.5 pl-5 pr-3 align-top">
                      <Link to={`/bags/${b.id}`} className="font-mono text-[15px] font-semibold hover:text-brand-600">{b.bag_code}</Link>
                      <div className="mt-0.5 text-xs text-slate-500">{fmtDateTime(b.created_at)}{b.seal_no && <> · Seal {b.seal_no}</>}</div>
                    </td>
                    <td className="px-3 py-3.5 align-top text-sm">
                      <div className="flex items-center gap-1.5 font-medium">{locName(b.location_id)} <ArrowRight size={14} className="text-slate-300" /> {b.destination || <span className="font-normal text-slate-400">No destination</span>}</div>
                    </td>
                    <td className="px-3 py-3.5 align-top text-sm">
                      <div className="font-medium">{b.bookings} booking{b.bookings === 1 ? '' : 's'}</div>
                      <div className="text-xs text-slate-500">{b.pieces} box{b.pieces === 1 ? '' : 'es'} · {b.weight_kg ?? b.contents_weight} kg</div>
                    </td>
                    {seeDockets && (
                      <td className="px-3 py-3.5 align-top">
                        {b.docket_no ? <Link to={`/dockets/${b.docket_id}`} className="whitespace-nowrap rounded-md bg-amber-50 px-2 py-1 font-mono text-xs text-amber-800 hover:underline">{b.docket_no}</Link> : <span className="text-xs text-slate-300">—</span>}
                      </td>
                    )}
                    <td className="px-3 py-3.5 align-top">
                      <StatusBlock b={b} canEdit={canEdit} onMove={() => setMoving(b)} />
                    </td>
                    <td className="px-3 py-3.5 align-top text-xs text-slate-500">{fmtDateTime(b.updated_at)}</td>
                    <td className="py-3.5 pr-5 align-top"><Link to={`/bags/${b.id}`} className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-ink"><ChevronRight size={18} /></Link></td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* phones / tablets */}
            <ul className="divide-y divide-slate-100 lg:hidden">
              {rows.map((b) => (
                <li key={b.id} className="px-4 py-4 active:bg-slate-50" onClick={(e) => { if (!(e.target as HTMLElement).closest('a, button')) nav(`/bags/${b.id}`) }}>
                  <div className="flex items-center gap-3">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500"><Package size={20} /></div>
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[15px] font-semibold">{b.bag_code}</div>
                      <div className="truncate text-sm text-slate-500">{locName(b.location_id)} → {b.destination || 'No destination'}</div>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${BAG_STYLE[b.status]}`}>{b.status}</span>
                  </div>
                  <div className="mt-3 pl-[52px]">
                    <Progress status={b.status} />
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                      <span><b className="text-ink">{b.bookings}</b> bookings</span>
                      <span><b className="text-ink">{b.pieces}</b> boxes</span>
                      <span><b className="text-ink">{b.weight_kg ?? b.contents_weight}</b> kg</span>
                      {seeDockets && b.docket_no && <Link to={`/dockets/${b.docket_id}`} className="font-mono text-amber-700">{b.docket_no}</Link>}
                    </div>
                    {b.current_location && <div className="mt-1 flex items-center gap-1 text-xs text-slate-500"><MapPin size={12} /> {b.current_location}</div>}
                    <div className="mt-3 flex items-center justify-between">
                      <span className="text-[11px] text-slate-400">Updated {fmtDateTime(b.updated_at)}</span>
                      {canEdit && NEXT[b.status] && (
                        <button onClick={() => setMoving(b)} className="inline-flex items-center gap-1 rounded-lg bg-ink px-3 py-1.5 text-xs font-medium text-white">{NEXT[b.status]} <ArrowRight size={13} /></button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            {more && (
              <div className="border-t border-slate-100 p-3 text-center">
                <button className="btn-ghost btn-sm" onClick={() => load(true, rows.length)}>Load more</button>
              </div>
            )}
          </>
        )}
      </div>

      {moving && <BagStatusModal bag={moving} onClose={() => setMoving(null)} onSaved={(m) => { setMoving(null); setToast(m); reload() }} />}
      {creating && <NewBagModal onClose={() => setCreating(false)} onCreated={(id) => nav(`/bags/${id}`)} />}
    </div>
  )
}

function StatusBlock({ b, canEdit, onMove }: { b: BagSummary; canEdit: boolean; onMove: () => void }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${BAG_STYLE[b.status]}`}>{b.status}</span>
        {canEdit && NEXT[b.status] && (
          <button onClick={onMove} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-brand-600 hover:bg-brand-50" title="Update bag status">
            {NEXT[b.status]} <ArrowRight size={12} />
          </button>
        )}
      </div>
      <Progress status={b.status} />
      {b.current_location && <div className="flex items-center gap-1 text-xs text-slate-500"><MapPin size={12} /> {b.current_location}</div>}
    </div>
  )
}

function NewBagModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [dest, setDest] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function create(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const { data, error } = await supabase.from('bags').insert({ destination: dest || null, notes: notes || null }).select('id').single()
    setBusy(false)
    if (error) return setError(error.message)
    onCreated(data.id as string)
  }
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" onClick={onClose}>
      <form onSubmit={create} className="w-full space-y-4 rounded-t-2xl bg-white p-6 shadow-2xl sm:max-w-md sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div>
          <h3 className="text-lg font-semibold">New bag</h3>
          <p className="text-sm text-slate-500">A bag code is generated. You'll add bookings on the next screen.</p>
        </div>
        <label className="block"><span className="label">Destination hub / city / PIN</span>
          <input className="input" autoFocus value={dest} onChange={(e) => setDest(e.target.value)} placeholder="e.g. Imphal Hub 795001" /></label>
        <label className="block"><span className="label">Notes (optional)</span>
          <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create bag'}</button>
        </div>
      </form>
    </div>
  )
}