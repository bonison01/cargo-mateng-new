// /home/claude/cargoflow/src/pages/DocketDetail.tsx
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRightLeft, BadgeIndianRupee, CircleCheck, Package, Pencil, Plus, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate, fmtDateTime, inr } from '../lib/charges'
import { PAYMENT_METHODS, type BagSummary, type Docket } from '../lib/types'
import { Spinner } from '../components/ui'
import { Empty } from '../components/settings-ui'
import { BAG_STYLE } from './Bags'
import { DOCKET_STYLE, DocketDrawer } from './Dockets'

export default function DocketDetail() {
  const { id } = useParams()
  const { hasJob } = useAuth()
  const canEdit = hasJob('dockets')
  const [d, setD] = useState<Docket | null>(null)
  const [bags, setBags] = useState<BagSummary[]>([])
  const [pool, setPool] = useState<BagSummary[]>([])
  const [others, setOthers] = useState<Docket[]>([])
  const [picked, setPicked] = useState<string[]>([])
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(false)
  const [paying, setPaying] = useState(false)
  const [method, setMethod] = useState('Bank Transfer'); const [ref, setRef] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    const [a, b, c, o] = await Promise.all([
      supabase.from('dockets').select('*').eq('id', id).single(),
      supabase.from('bag_summary').select('*').eq('docket_id', id).order('bag_code'),
      supabase.from('bag_summary').select('*').neq('status', 'Closed').order('created_at', { ascending: false }).limit(200),
      supabase.from('dockets').select('*').in('status', ['Open', 'Billed']).neq('id', id).order('docket_date', { ascending: false }).limit(50),
    ])
    setD(a.data as Docket); setBags((b.data as BagSummary[]) ?? [])
    setPool(((c.data as BagSummary[]) ?? []).filter((x) => x.docket_id !== id))
    setOthers((o.data as Docket[]) ?? [])
  }, [id])
  useEffect(() => { load() }, [load])

  async function assign(bagId: string, docketId: string | null) {
    const { data, error } = await supabase.rpc('assign_bag_docket', { p_bag: bagId, p_docket: docketId })
    if (error) { setMsg({ ok: false, text: error.message }); return false }
    const r = data as { bag_code: string; from: string | null; to: string | null }
    setMsg({ ok: true, text: r.to ? `${r.bag_code} → ${r.to}${r.from ? ` (moved from ${r.from})` : ''}` : `${r.bag_code} removed from docket` })
    return true
  }
  async function addPicked() {
    for (const b of picked) await assign(b, id!)
    setPicked([]); setAdding(false); load()
  }
  async function pay() {
    const { error } = await supabase.rpc('pay_docket', { p_docket: id, p_method: method, p_reference: ref || null })
    if (error) setMsg({ ok: false, text: error.message }); else { setPaying(false); setMsg({ ok: true, text: 'Docket marked paid and added to cash flow.' }); load() }
  }

  if (!d) return <Spinner />
  const open = d.status === 'Open' || d.status === 'Billed'
  const weight = bags.reduce((a, b) => a + Number(b.weight_kg ?? b.contents_weight ?? 0), 0)
  const bookings = bags.reduce((a, b) => a + Number(b.bookings), 0)

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Link to="/dockets" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-ink"><ArrowLeft size={16} /> All dockets</Link>

      <div className="card flex flex-wrap items-start justify-between gap-4 p-6">
        <div>
          <div className="text-xs uppercase tracking-wide text-slate-500">Docket · {d.carrier}</div>
          <div className="font-mono text-3xl font-bold">{d.docket_no}</div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${DOCKET_STYLE[d.status]}`}>{d.status}</span>
            {fmtDate(d.docket_date)}{d.flight_no && ` · ${d.flight_no}`}{(d.origin || d.destination) && ` · ${[d.origin, d.destination].filter(Boolean).join(' → ')}`}
          </div>
        </div>
        <div className="flex gap-2">{canEdit && <button className="btn-ghost" onClick={() => setEditing(true)}><Pencil size={16} /> Edit</button>}</div>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <div className="card p-4"><div className="text-xs uppercase text-slate-500">Bags</div><div className="text-2xl font-bold">{bags.length}</div></div>
        <div className="card p-4"><div className="text-xs uppercase text-slate-500">Bookings inside</div><div className="text-2xl font-bold">{bookings}</div></div>
        <div className="card p-4"><div className="text-xs uppercase text-slate-500">Weight</div><div className="text-2xl font-bold">{weight.toFixed(1)} kg</div>
          {d.charged_weight != null && <div className="text-xs text-slate-500">carrier charged {d.charged_weight} kg</div>}</div>
        <div className={`rounded-2xl border p-4 ${d.status === 'Paid' ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
          <div className="flex items-center gap-1.5 text-xs uppercase text-slate-600"><BadgeIndianRupee size={15} /> Payable to carrier</div>
          <div className="text-2xl font-bold">{inr(d.amount_payable)}</div>
          {d.status === 'Paid'
            ? <div className="flex items-center gap-1 text-xs text-emerald-700"><CircleCheck size={14} /> Paid {fmtDateTime(d.paid_at)} · {d.paid_method}</div>
            : hasJob('accounts', 'cashflow') && <button className="mt-1 text-sm font-medium text-brand-700 hover:underline" onClick={() => setPaying(!paying)}>Mark paid →</button>}
          {d.carrier_invoice_no && <div className="text-xs text-slate-500">Invoice {d.carrier_invoice_no}</div>}
        </div>
      </div>

      {paying && (
        <div className="card flex flex-wrap items-end gap-3 p-4">
          <label className="block"><span className="label">Paid via</span><select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
          <label className="block flex-1"><span className="label">Reference / UTR</span><input className="input" value={ref} onChange={(e) => setRef(e.target.value)} /></label>
          <button className="btn bg-emerald-600 text-white hover:bg-emerald-700" onClick={pay}>Confirm payment of {inr(d.amount_payable)}</button>
        </div>
      )}
      {msg && <p className={`rounded-lg px-4 py-2.5 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>{msg.text}</p>}

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="font-semibold">Bags in this docket</h2>
          {canEdit && open && <button className="btn-primary btn-sm" onClick={() => setAdding(!adding)}>{adding ? <><X size={16} /> Close</> : <><Plus size={16} /> Add bags</>}</button>}
        </div>

        {adding && (
          <div className="space-y-3 border-b border-slate-100 bg-slate-50 p-5">
            <p className="text-sm text-slate-600">Pick bags to add. Bags already under another docket will be <b>moved</b> here.</p>
            <div className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full">
                <tbody className="divide-y divide-slate-100">
                  {pool.map((b) => (
                    <tr key={b.id} className={`cursor-pointer hover:bg-slate-50 ${picked.includes(b.id) ? 'bg-brand-50' : ''}`}
                      onClick={() => setPicked(picked.includes(b.id) ? picked.filter((x) => x !== b.id) : [...picked, b.id])}>
                      <td className="td w-8"><input type="checkbox" readOnly checked={picked.includes(b.id)} /></td>
                      <td className="td font-mono font-medium">{b.bag_code}</td>
                      <td className="td">{b.destination || '—'}</td>
                      <td className="td">{b.bookings} bookings · {b.weight_kg ?? b.contents_weight} kg</td>
                      <td className="td"><span className={`rounded-full px-2 py-0.5 text-xs ${BAG_STYLE[b.status] ?? ''}`}>{b.status}</span></td>
                      <td className="td text-xs">{b.docket_no ? <span className="text-amber-700">in {b.docket_no} (will move)</span> : <span className="text-slate-400">no docket</span>}</td>
                    </tr>
                  ))}
                  {!pool.length && <tr><td className="p-6 text-center text-sm text-slate-400">No other open bags.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end"><button className="btn-primary" disabled={!picked.length} onClick={addPicked}>Add {picked.length || ''} bag{picked.length === 1 ? '' : 's'}</button></div>
          </div>
        )}

        {!bags.length ? (
          <div className="p-6"><Empty icon={<Package size={22} />} title="No bags in this docket" text="Add the bags you handed to the carrier under this docket number." /></div>
        ) : (
          <table className="w-full">
            <thead className="bg-slate-50"><tr><th className="th">Bag</th><th className="th">Destination</th><th className="th text-right">Bookings</th><th className="th text-right">Weight</th><th className="th">Status</th><th className="th text-right">Actions</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {bags.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50">
                  <td className="td"><Link className="font-mono font-semibold text-brand-600" to={`/bags/${b.id}`}>{b.bag_code}</Link>{b.seal_no && <div className="text-xs text-slate-400">seal {b.seal_no}</div>}</td>
                  <td className="td">{b.destination || '—'}</td>
                  <td className="td text-right">{b.bookings}</td>
                  <td className="td text-right">{b.weight_kg ?? b.contents_weight} kg</td>
                  <td className="td"><span className={`rounded-full px-2 py-0.5 text-xs ${BAG_STYLE[b.status] ?? ''}`}>{b.status}</span></td>
                  <td className="td">
                    {canEdit && open && (
                      <div className="flex items-center justify-end gap-2">
                        <label className="inline-flex items-center gap-1 text-xs text-slate-500"><ArrowRightLeft size={14} />
                          <select className="input w-auto py-1 text-xs" value="" onChange={async (e) => { if (e.target.value && await assign(b.id, e.target.value)) load() }}>
                            <option value="">Move to…</option>{others.map((o) => <option key={o.id} value={o.id}>{o.docket_no} · {o.carrier}</option>)}
                          </select></label>
                        <button className="text-xs text-rose-600 hover:underline" onClick={async () => { if (await assign(b.id, null)) load() }}>Remove</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {d.notes && <p className="text-sm text-slate-600">Notes: {d.notes}</p>}
      {editing && <DocketDrawer docket={d} onClose={() => setEditing(false)} onDone={() => { setEditing(false); load() }} />}
    </div>
  )
}