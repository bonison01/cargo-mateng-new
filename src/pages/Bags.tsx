// /home/claude/cargoflow/src/pages/Bags.tsx
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CheckSquare, ChevronRight, Copy, Download, MapPin, Minus, Package, Plus, Printer, Search, StickyNote, Trash2, Truck, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDateTime } from '../lib/charges'
import { BAG_STATUSES, type BagSummary } from '../lib/types'
import { Spinner } from '../components/ui'
import BagStatusModal from '../components/BagStatusModal'
import BagDrawer from '../components/BagDrawer'

export const BAG_STYLE: Record<string, string> = {
  Open: 'bg-sky-100 text-sky-700', Sealed: 'bg-violet-100 text-violet-700', Dispatched: 'bg-blue-100 text-blue-700',
  'In Transit': 'bg-indigo-100 text-indigo-700', 'Arrived at Warehouse': 'bg-amber-100 text-amber-800',
  'Out for Delivery': 'bg-fuchsia-100 text-fuchsia-700', Received: 'bg-emerald-100 text-emerald-700', Closed: 'bg-slate-200 text-slate-600',
}
const NEXT: Record<string, string> = {
  Open: 'Seal', Sealed: 'Dispatch', Dispatched: 'In transit', 'In Transit': 'Arrived', 'Arrived at Warehouse': 'Out for delivery',
  'Out for Delivery': 'Received', Received: 'Close',
}

type Tab = 'active' | 'all' | 'open' | 'sealed' | 'moving' | 'received' | 'closed'
const MOVING = ['Dispatched', 'In Transit', 'Arrived at Warehouse', 'Out for Delivery']
const TABS: { key: Tab; label: string; statuses: string[] }[] = [
  { key: 'active', label: 'Active', statuses: BAG_STATUSES.filter((s) => s !== 'Received') },
  { key: 'open', label: 'Open', statuses: ['Open'] },
  { key: 'sealed', label: 'Sealed', statuses: ['Sealed'] },
  { key: 'moving', label: 'On the way', statuses: MOVING },
  { key: 'received', label: 'Received', statuses: ['Received'] },
  { key: 'closed', label: 'Closed', statuses: ['Closed'] },
  { key: 'all', label: 'All', statuses: [] },
]
const PAGE = 50
const COLS = 'id, bag_code, location_id, destination, notes, status, seal_no, weight_kg, current_location, docket_id, docket_no, bookings, pieces, contents_weight, created_at, updated_at'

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
  const [rows, setRows] = useState<BagSummary[] | null>(null)
  const [more, setMore] = useState(false)
  const [tab, setTab] = useState<Tab>('active')
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [loc, setLoc] = useState('')
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [creating, setCreating] = useState(false)
  const [copying, setCopying] = useState<BagSummary | null>(null)
  const [noting, setNoting] = useState<BagSummary | null>(null)
  const [viewing, setViewing] = useState<string | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [sel, setSel] = useState<Map<string, BagSummary>>(new Map())
  const [bulkMove, setBulkMove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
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
  const picked = [...sel.values()]
  const isSel = (id: string) => sel.has(id)
  const toggle = (b: BagSummary) => setSel((m) => { const n = new Map(m); if (n.has(b.id)) n.delete(b.id); else n.set(b.id, b); return n })
  const allOnPage = !!rows?.length && rows.every((b) => sel.has(b.id))
  const togglePage = () => setSel((m) => { const n = new Map(m); rows?.forEach((b) => (allOnPage ? n.delete(b.id) : n.set(b.id, b))); return n })
  const endSelect = () => { setSelecting(false); setSel(new Map()); setErr('') }
  const openRow = (e: React.MouseEvent, b: BagSummary) => {
    if ((e.target as HTMLElement).closest('a, button, input')) return
    if (selecting) toggle(b); else setViewing(b.id)
  }

  const printSel = (mode: string) => window.open(`/bags/print?mode=${mode}&ids=${picked.map((b) => b.id).join(',')}`, '_blank')
  function exportSel() {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csv = ['Bag,From,To,Status,Bookings,Boxes,Weight kg,Seal,Docket,Now at,Note,Created',
      ...picked.map((b) => [b.bag_code, locName(b.location_id), b.destination, b.status, b.bookings, b.pieces, b.weight_kg ?? b.contents_weight, b.seal_no, b.docket_no, b.current_location, b.notes, fmtDateTime(b.created_at)].map(esc).join(','))].join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `bags-${picked.length}.csv`; a.click()
  }
  async function deleteSel() {
    const full = picked.filter((b) => b.bookings > 0)
    const msg = `Delete ${picked.length} bag(s)?\n${picked.map((b) => b.bag_code).join(', ')}` +
      (full.length ? `\n\n${full.length} of them still have bookings (${full.reduce((a, b) => a + b.bookings, 0)} in total). Those bookings go back to "To bag".` : '') +
      '\n\nThis cannot be undone.'
    if (!confirm(msg)) return
    setBusy(true); setErr('')
    const { data, error } = await supabase.rpc('delete_bags', { p_ids: picked.map((b) => b.id) })
    setBusy(false)
    if (error) return setErr(error.message)
    setToast(`${data} bag(s) deleted.`); endSelect(); reload()
  }

  const tabCount = (t: (typeof TABS)[number]) =>
    t.statuses.length ? t.statuses.reduce((a, s) => a + (counts[s] ?? 0), 0) : Object.values(counts).reduce((a, n) => a + n, 0)

  return (
    <div className={`mx-auto max-w-[1400px] space-y-5 ${selecting ? 'pb-40 lg:pb-24' : ''}`}>
      {/* header */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">Bags</h1>
          <p className="truncate text-sm text-slate-500">Group bookings under one bag code. Bookings move with their bag until it is Received.</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button className={`btn ${selecting ? 'bg-ink text-white' : 'btn-ghost'}`} onClick={() => (selecting ? endSelect() : setSelecting(true))}>
            {selecting ? <X size={16} /> : <CheckSquare size={16} />} <span className="hidden sm:inline">{selecting ? 'Done' : 'Select'}</span>
          </button>
          {canEdit && <button className="btn-primary" onClick={() => setCreating(true)}><Plus size={16} /> <span className="hidden sm:inline">New bag</span><span className="sm:hidden">New</span></button>}
        </div>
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
            <div className="text-sm text-slate-500">{term || tab !== 'active' ? 'Nothing matches this tab or search.' : 'Create a bag, then scan bookings into it.'}</div>
          </div>
        ) : (
          <>
            {/* desktop */}
            <table className="hidden w-full lg:table">
              <thead className="border-b border-slate-200 bg-slate-50/70">
                <tr className="text-left text-xs font-medium text-slate-500">
                  {selecting && <th className="w-10 py-3 pl-5"><input type="checkbox" className="h-4 w-4" checked={allOnPage} onChange={togglePage} title="Select all shown" /></th>}
                  <th className={`py-3 pr-3 ${selecting ? 'pl-2' : 'pl-5'}`}>Bag</th>
                  <th className="px-3 py-3">Route</th>
                  <th className="px-3 py-3">Contents</th>
                  {seeDockets && <th className="px-3 py-3">Docket</th>}
                  <th className="w-64 px-3 py-3">Status</th>
                  <th className="w-32 px-3 py-3">Updated</th>
                  <th className="w-20 py-3 pr-5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((b) => (
                  <tr key={b.id} className={`cursor-pointer transition hover:bg-slate-50 ${isSel(b.id) ? 'bg-brand-50/70' : ''}`} onClick={(e) => openRow(e, b)}>
                    {selecting && <td className="py-3.5 pl-5 align-top"><input type="checkbox" className="mt-1 h-4 w-4" checked={isSel(b.id)} onChange={() => toggle(b)} /></td>}
                    <td className={`py-3.5 pr-3 align-top ${selecting ? 'pl-2' : 'pl-5'}`}>
                      <span className="font-mono text-[15px] font-semibold">{b.bag_code}</span>
                      <div className="mt-0.5 text-xs text-slate-500">{fmtDateTime(b.created_at)}{b.seal_no && <> · Seal {b.seal_no}</>}</div>
                    </td>
                    <td className="px-3 py-3.5 align-top text-sm">
                      <div className="flex items-center gap-1.5 font-medium">{locName(b.location_id)} <ArrowRight size={14} className="text-slate-300" /> {b.destination || <span className="font-normal text-slate-400">No destination</span>}</div>
                      <NoteLine b={b} canEdit={canEdit} onEdit={() => setNoting(b)} />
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
                    <td className="py-3.5 pr-5 align-top">
                      <div className="flex items-center gap-0.5">
                        {canEdit && <button title="Duplicate this bag (new bag number)" onClick={() => setCopying(b)} className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-ink"><Copy size={16} /></button>}
                        <button title="Open bag" onClick={() => setViewing(b.id)} className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-ink"><ChevronRight size={18} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* phones / tablets */}
            <ul className="divide-y divide-slate-100 lg:hidden">
              {rows.map((b) => (
                <li key={b.id} className={`px-4 py-4 active:bg-slate-50 ${isSel(b.id) ? 'bg-brand-50/70' : ''}`} onClick={(e) => openRow(e, b)}>
                  <div className="flex items-center gap-3">
                    {selecting
                      ? <div className="grid h-10 w-10 shrink-0 place-items-center"><input type="checkbox" className="h-5 w-5" checked={isSel(b.id)} onChange={() => toggle(b)} /></div>
                      : <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500"><Package size={20} /></div>}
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
                    <NoteLine b={b} canEdit={canEdit} onEdit={() => setNoting(b)} />
                    <div className="mt-3 flex items-center gap-2">
                      <span className="mr-auto text-[11px] text-slate-400">Updated {fmtDateTime(b.updated_at)}</span>
                      {canEdit && <button onClick={() => setCopying(b)} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600"><Copy size={13} /> Duplicate</button>}
                      {canEdit && NEXT[b.status] && (
                        <button onClick={() => setMoving(b)} className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-ink px-3 py-1.5 text-xs font-medium text-white">{NEXT[b.status]} <ArrowRight size={13} /></button>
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

      {selecting && (
        <div className="no-print fixed inset-x-3 bottom-20 z-30 rounded-2xl bg-ink p-3 text-white shadow-2xl lg:inset-x-auto lg:bottom-6 lg:left-1/2 lg:-translate-x-1/2">
          {err && <p className="mb-2 rounded-lg bg-rose-500/20 px-3 py-2 text-sm text-rose-100">{err}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto whitespace-nowrap px-1 text-sm">{picked.length ? <><b>{picked.length}</b> selected</> : 'Tap bags to select'}</span>
            {picked.length > 0 && <>
              <button className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-sm font-medium hover:bg-white/20" onClick={() => printSel('both')}><Printer size={15} /> Print</button>
              <button className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-sm font-medium hover:bg-white/20" onClick={() => printSel('tags')} title="Print bag tags only"><Package size={15} /> Tags</button>
              {canEdit && <button className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-sm font-medium hover:bg-white/20" onClick={() => setBulkMove(true)}><Truck size={15} /> Status</button>}
              <button className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-sm font-medium hover:bg-white/20" onClick={exportSel}><Download size={15} /> CSV</button>
              {canEdit && <button className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-3 py-2 text-sm font-medium hover:bg-rose-600 disabled:opacity-50" disabled={busy} onClick={deleteSel}><Trash2 size={15} /> {busy ? 'Deleting…' : 'Delete'}</button>}
            </>}
            <button className="rounded-lg px-2 py-2 text-sm text-white/70 hover:bg-white/10" onClick={endSelect}>Cancel</button>
          </div>
        </div>
      )}
      {bulkMove && <BagStatusModal bags={picked} onClose={() => setBulkMove(false)} onSaved={(m) => { setBulkMove(false); setToast(m); endSelect(); reload() }} />}
      {moving && <BagStatusModal bag={moving} onClose={() => setMoving(null)} onSaved={(m) => { setMoving(null); setToast(m); reload() }} />}
      {(creating || copying) && (
        <NewBagsModal from={copying} onClose={() => { setCreating(false); setCopying(null) }}
          onCreated={(made) => {
            setCreating(false); setCopying(null)
            if (made.length === 1 && !copying) { reload(); return setViewing(made[0].id) }
            setToast(`${made.length} bag${made.length === 1 ? '' : 's'} created: ${made[0].bag_code}${made.length > 1 ? ` … ${made[made.length - 1].bag_code}` : ''}`); setTab('active'); reload()
          }} />
      )}
      {viewing && <BagDrawer bagId={viewing} locName={locName} onClose={() => setViewing(null)} onChanged={reload} />}
      {noting && <NotesModal bag={noting} onClose={() => setNoting(null)} onSaved={() => { setNoting(null); reload() }} />}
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

function NoteLine({ b, canEdit, onEdit }: { b: BagSummary; canEdit: boolean; onEdit: () => void }) {
  if (!b.notes && !canEdit) return null
  return b.notes ? (
    <button disabled={!canEdit} onClick={onEdit} title={canEdit ? 'Edit note' : undefined}
      className="mt-1.5 flex max-w-xs items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1 text-left text-xs text-amber-900 enabled:hover:bg-amber-100">
      <StickyNote size={12} className="mt-0.5 shrink-0" /><span className="line-clamp-2 whitespace-pre-line">{b.notes}</span>
    </button>
  ) : (
    <button onClick={onEdit} className="mt-1 inline-flex items-center gap-1 text-xs text-slate-400 hover:text-brand-600"><StickyNote size={12} /> Add note</button>
  )
}

function Sheet({ title, sub, onClose, children }: { title: string; sub: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" onClick={onClose}>
      <div className="flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-2xl sm:max-w-md sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-5">
          <div><h3 className="text-lg font-semibold">{title}</h3><p className="text-sm text-slate-500">{sub}</p></div>
          <button className="rounded-lg p-1 text-slate-400 hover:bg-slate-100" onClick={onClose}><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

/** New bags (one or many at once, same destination), or copies of an existing bag with new bag numbers. */
function NewBagsModal({ from, onClose, onCreated }: { from: BagSummary | null; onClose: () => void; onCreated: (made: { id: string; bag_code: string }[]) => void }) {
  const [dest, setDest] = useState(from?.destination ?? '')
  const [count, setCount] = useState(1)
  const [notes, setNotes] = useState<string[]>([from?.notes ?? ''])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const setN = (n: number) => {
    n = Math.max(1, Math.min(50, Math.floor(n) || 1))
    setCount(n); setNotes((prev) => Array.from({ length: n }, (_, i) => prev[i] ?? (from?.notes ?? '')))
  }
  async function create(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const rows = notes.map((n) => ({ destination: dest.trim() || null, notes: n.trim() || null, ...(from?.location_id ? { location_id: from.location_id } : {}) }))
    const { data, error } = await supabase.from('bags').insert(rows).select('id, bag_code')
    setBusy(false)
    if (error) return setError(error.message)
    onCreated(((data as { id: string; bag_code: string }[]) ?? []).sort((a, b) => a.bag_code.localeCompare(b.bag_code)))
  }
  return (
    <Sheet title={from ? `Duplicate ${from.bag_code}` : 'New bags'} onClose={onClose}
      sub={from ? 'Makes new bag(s) with new bag numbers and the same destination and note. Bookings are not copied.' : 'Bag numbers are generated in order. You add bookings to each bag afterwards.'}>
      <form onSubmit={create} className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <label className="block"><span className="label">Destination hub / city / PIN {count > 1 && '(same for all)'}</span>
            <input className="input" autoFocus={!from} value={dest} onChange={(e) => setDest(e.target.value)} placeholder="e.g. Imphal Hub 795001" /></label>
          <div>
            <span className="label">{from ? 'How many copies?' : 'How many bags?'}</span>
            <div className="flex items-center gap-2">
              <button type="button" className="btn-ghost h-11 w-11 p-0" onClick={() => setN(count - 1)} disabled={count <= 1}><Minus size={16} /></button>
              <input className="input h-11 w-20 text-center text-lg font-bold" type="number" min={1} max={50} value={count} onChange={(e) => setN(Number(e.target.value))} />
              <button type="button" className="btn-ghost h-11 w-11 p-0" onClick={() => setN(count + 1)} disabled={count >= 50}><Plus size={16} /></button>
              <span className="text-xs text-slate-500">up to 50</span>
            </div>
          </div>
          <div className="space-y-2">
            <span className="label">{count > 1 ? 'Note for each bag (optional)' : 'Note (optional)'}</span>
            {notes.map((n, i) => (
              <div key={i} className="flex items-center gap-2">
                {count > 1 && <span className="w-12 shrink-0 text-xs font-medium text-slate-500">Bag {i + 1}</span>}
                <input className="input" value={n} placeholder={count > 1 ? 'e.g. Medicines / fragile' : 'e.g. Fragile items, keep upright'}
                  onChange={(e) => setNotes(notes.map((x, j) => (j === i ? e.target.value : x)))} />
              </div>
            ))}
            {count > 1 && notes[0] && notes.some((x) => x !== notes[0]) && (
              <button type="button" className="text-xs text-brand-600 hover:underline" onClick={() => setNotes(notes.map(() => notes[0]))}>Use Bag 1's note for all</button>
            )}
          </div>
          {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 p-4">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Creating…' : count > 1 ? `Create ${count} bags` : from ? 'Create copy' : 'Create bag'}</button>
        </div>
      </form>
    </Sheet>
  )
}

function NotesModal({ bag, onClose, onSaved }: { bag: BagSummary; onClose: () => void; onSaved: () => void }) {
  const [notes, setNotes] = useState(bag.notes ?? '')
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    const { error } = await supabase.from('bags').update({ notes: notes.trim() || null }).eq('id', bag.id)
    setBusy(false); if (error) setError(error.message); else onSaved()
  }
  return (
    <Sheet title={`Note · ${bag.bag_code}`} sub={`${bag.destination || 'No destination'} · ${bag.status}`} onClose={onClose}>
      <form onSubmit={save} className="space-y-4 p-5">
        <textarea className="input" rows={4} autoFocus value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Fragile, keep upright · handed to driver Tomba" />
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save note'}</button>
        </div>
      </form>
    </Sheet>
  )
}