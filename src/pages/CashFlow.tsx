// /home/claude/cargoflow/src/pages/CashFlow.tsx
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, Download, Pencil, Plus, Scale, Search, Trash2, Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate, inr } from '../lib/charges'
import { CASH_IN_CATEGORIES, CASH_OUT_CATEGORIES, PAYMENT_METHODS, type CashEntry } from '../lib/types'
import { Spinner } from '../components/ui'
import { Drawer, Empty } from '../components/settings-ui'

type Preset = 'today' | '7d' | '30d' | 'month' | 'lastmonth' | 'custom'
const PRESETS: Record<Preset, string> = { today: 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days', month: 'This month', lastmonth: 'Last month', custom: 'Custom' }
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
function range(p: Preset, f: string, t: string): [string, string] {
  const n = new Date(), day = 864e5
  return {
    today: [iso(n), iso(n)], '7d': [iso(new Date(+n - 6 * day)), iso(n)], '30d': [iso(new Date(+n - 29 * day)), iso(n)],
    month: [iso(new Date(n.getFullYear(), n.getMonth(), 1)), iso(n)],
    lastmonth: [iso(new Date(n.getFullYear(), n.getMonth() - 1, 1)), iso(new Date(n.getFullYear(), n.getMonth(), 0))],
    custom: [f, t],
  }[p] as [string, string]
}
const SOURCE: Record<CashEntry['source'], { label: string; cls: string }> = {
  booking_payment: { label: 'Booking', cls: 'bg-sky-50 text-sky-700' },
  manual: { label: 'Manual', cls: 'bg-slate-100 text-slate-600' },
  payment_note: { label: 'Payment note', cls: 'bg-violet-50 text-violet-700' },
  docket: { label: 'Docket', cls: 'bg-amber-50 text-amber-800' },
}

function EntryDrawer({ entry, onClose, onDone }: { entry: Partial<CashEntry>; onClose: () => void; onDone: () => void }) {
  const [e, setE] = useState({
    direction: entry.direction ?? 'out', amount: String(entry.amount ?? ''), entry_date: entry.entry_date ?? iso(new Date()),
    category: entry.category ?? '', method: entry.method ?? 'Cash', party: entry.party ?? '', reference: entry.reference ?? '', description: entry.description ?? '',
  })
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const cats = e.direction === 'in' ? CASH_IN_CATEGORIES : CASH_OUT_CATEGORIES
  async function save() {
    if (!(Number(e.amount) > 0)) return setError('Enter an amount')
    if (!e.category) return setError('Choose a category')
    setBusy(true)
    const row = { ...e, amount: Number(e.amount), party: e.party || null, reference: e.reference || null, description: e.description || null, source: 'manual' }
    const { error } = entry.id ? await supabase.from('cash_entries').update(row).eq('id', entry.id) : await supabase.from('cash_entries').insert(row)
    setBusy(false); if (error) setError(error.message); else onDone()
  }
  async function del() {
    if (!confirm('Delete this entry?')) return
    const { error } = await supabase.from('cash_entries').delete().eq('id', entry.id!)
    if (error) setError(error.message); else onDone()
  }
  return (
    <Drawer title={entry.id ? 'Edit entry' : 'New cash entry'} subtitle="Manual income or expense." onClose={onClose}
      footer={<>
        {entry.id && <button className="mr-auto inline-flex items-center gap-1.5 text-sm text-red-600" onClick={del}><Trash2 size={15} /> Delete</button>}
        {error && <span className="mr-2 text-sm text-red-600">{error}</span>}
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
      </>}>
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
        {(['in', 'out'] as const).map((d) => (
          <button key={d} type="button" onClick={() => setE({ ...e, direction: d, category: '' })}
            className={`flex items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-medium ${e.direction === d ? (d === 'in' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white') : 'text-slate-600'}`}>
            {d === 'in' ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}{d === 'in' ? 'Money in' : 'Money out'}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className="label">Amount (₹)</span><input className="input text-xl font-bold" type="number" min={0} step="0.01" value={e.amount} onChange={(x) => setE({ ...e, amount: x.target.value })} autoFocus /></label>
        <label className="block"><span className="label">Date</span><input className="input" type="date" value={e.entry_date} onChange={(x) => setE({ ...e, entry_date: x.target.value })} /></label>
      </div>
      <div>
        <span className="label">Category</span>
        <div className="flex flex-wrap gap-1.5">
          {cats.map((c) => (
            <button key={c} type="button" onClick={() => setE({ ...e, category: c })}
              className={`rounded-full border px-3 py-1 text-sm ${e.category === c ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 hover:border-slate-400'}`}>{c}</button>
          ))}
        </div>
        <input className="input mt-2" placeholder="…or type another category" value={cats.includes(e.category as never) ? '' : e.category} onChange={(x) => setE({ ...e, category: x.target.value })} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className="label">Method</span><select className="input" value={e.method} onChange={(x) => setE({ ...e, method: x.target.value })}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
        <label className="block"><span className="label">Reference / UTR</span><input className="input" value={e.reference} onChange={(x) => setE({ ...e, reference: x.target.value })} /></label>
      </div>
      <label className="block"><span className="label">{e.direction === 'in' ? 'Received from' : 'Paid to'}</span><input className="input" value={e.party} onChange={(x) => setE({ ...e, party: x.target.value })} /></label>
      <label className="block"><span className="label">Description</span><textarea className="input" rows={2} value={e.description} onChange={(x) => setE({ ...e, description: x.target.value })} /></label>
    </Drawer>
  )
}

export default function CashFlow() {
  const { hasJob, myLocations } = useAuth()
  const canEdit = hasJob('accounts', 'cashflow')
  const [preset, setPreset] = useState<Preset>('month')
  const [from, setFrom] = useState(''); const [to, setTo] = useState('')
  const [dir, setDir] = useState<'' | 'in' | 'out'>('')
  const [source, setSource] = useState('')
  const [loc, setLoc] = useState('')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<CashEntry[] | null>(null)
  const [pending, setPending] = useState({ n: 0, amt: 0 })
  const [edit, setEdit] = useState<Partial<CashEntry> | null>(null)
  const [f, t] = range(preset, from, to)

  const load = useCallback(async () => {
    let qb = supabase.from('cash_entries').select('*').order('entry_date', { ascending: false }).order('created_at', { ascending: false }).limit(2000)
    if (f) qb = qb.gte('entry_date', f)
    if (t) qb = qb.lte('entry_date', t)
    if (loc) qb = qb.eq('location_id', loc)
    const { data } = await qb
    setRows((data as CashEntry[]) ?? [])
    const { data: pn } = await supabase.from('payment_notes').select('amount').eq('status', 'pending')
    const list = (pn as { amount: number }[]) ?? []
    setPending({ n: list.length, amt: list.reduce((a, x) => a + Number(x.amount), 0) })
  }, [f, t, loc])
  useEffect(() => { load() }, [load])

  const all = rows ?? []
  const shown = useMemo(() => all.filter((r) =>
    (!dir || r.direction === dir) && (!source || r.source === source) &&
    (!q || `${r.category} ${r.party ?? ''} ${r.description ?? ''} ${r.reference ?? ''}`.toLowerCase().includes(q.toLowerCase()))), [all, dir, source, q])
  const sum = (d: 'in' | 'out', xs = all) => xs.filter((r) => r.direction === d).reduce((a, r) => a + Number(r.amount), 0)
  const inAmt = sum('in'), outAmt = sum('out'), net = inAmt - outAmt
  const fromBookings = all.filter((r) => r.source === 'booking_payment').reduce((a, r) => a + Number(r.amount), 0)
  const byCat = (d: 'in' | 'out') => Object.entries(all.filter((r) => r.direction === d).reduce<Record<string, number>>((m, r) => ({ ...m, [r.category]: (m[r.category] ?? 0) + Number(r.amount) }), {}))
    .sort((a, b) => b[1] - a[1])
  const days = useMemo(() => {
    const m: Record<string, { in: number; out: number }> = {}
    for (const r of all) { m[r.entry_date] ??= { in: 0, out: 0 }; m[r.entry_date][r.direction] += Number(r.amount) }
    return Object.entries(m).sort((a, b) => a[0].localeCompare(b[0])).slice(-31)
  }, [all])
  const maxDay = Math.max(1, ...days.flatMap(([, v]) => [v.in, v.out]))

  function exportCsv() {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const lines = ['Date,Type,Category,Amount,Method,Party,Reference,Description,Source',
      ...shown.map((r) => [r.entry_date, r.direction === 'in' ? 'In' : 'Out', r.category, r.amount, r.method, r.party, r.reference, r.description, SOURCE[r.source].label].map(esc).join(','))]
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })); a.download = `cashflow-${f}-to-${t}.csv`; a.click()
  }

  if (!rows) return <Spinner />
  const Bar = ({ list, color }: { list: [string, number][]; color: string }) => {
    const max = Math.max(1, ...list.map((x) => x[1]))
    return (
      <div className="space-y-2.5">
        {list.slice(0, 7).map(([c, v]) => (
          <div key={c}>
            <div className="mb-1 flex justify-between text-sm"><span className="text-slate-600">{c}</span><span className="font-medium">{inr(v)}</span></div>
            <div className="h-2 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${color}`} style={{ width: `${(v / max) * 100}%` }} /></div>
          </div>
        ))}
        {!list.length && <p className="text-sm text-slate-400">Nothing in this period.</p>}
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold">Cash flow</h1><p className="text-sm text-slate-500">Money in and out. Booking payments, approved payment notes and paid dockets are added automatically.</p></div>
        <div className="flex gap-2">
          <button className="btn-ghost" onClick={exportCsv}><Download size={17} /> CSV</button>
          {canEdit && <button className="btn-primary" onClick={() => setEdit({})}><Plus size={17} /> Add entry</button>}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex flex-wrap gap-1 rounded-xl bg-white p-1 ring-1 ring-slate-200">
          {(Object.keys(PRESETS) as Preset[]).map((p) => (
            <button key={p} onClick={() => setPreset(p)} className={`rounded-lg px-3 py-1.5 text-sm ${preset === p ? 'bg-ink text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{PRESETS[p]}</button>
          ))}
        </div>
        {preset === 'custom' && <><input className="input w-auto" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /><input className="input w-auto" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></>}
        {myLocations.length > 1 && (
          <select className="input w-auto" value={loc} onChange={(e) => setLoc(e.target.value)}><option value="">All locations</option>{myLocations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
        )}
        <span className="text-sm text-slate-500">{f ? `${fmtDate(f)} – ${fmtDate(t)}` : ''}</span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-5">
          <div className="flex items-center gap-2 text-sm font-medium text-emerald-800"><ArrowDownLeft size={18} /> Money in</div>
          <div className="mt-2 text-2xl font-bold text-emerald-900">{inr(inAmt)}</div>
          <div className="text-xs text-emerald-800/70">{inr(fromBookings)} from bookings</div>
        </div>
        <div className="rounded-2xl border border-rose-100 bg-rose-50 p-5">
          <div className="flex items-center gap-2 text-sm font-medium text-rose-800"><ArrowUpRight size={18} /> Money out</div>
          <div className="mt-2 text-2xl font-bold text-rose-900">{inr(outAmt)}</div>
          <div className="text-xs text-rose-800/70">{all.filter((r) => r.direction === 'out').length} expenses</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-medium text-slate-600"><Scale size={18} /> Net</div>
          <div className={`mt-2 text-2xl font-bold ${net >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{net < 0 ? '−' : ''}{inr(Math.abs(net))}</div>
          <div className="text-xs text-slate-500">in − out for this period</div>
        </div>
        <Link to="/payment-notes" className="rounded-2xl border border-violet-100 bg-violet-50 p-5 transition hover:shadow-md">
          <div className="flex items-center gap-2 text-sm font-medium text-violet-800"><Wallet size={18} /> Awaiting approval</div>
          <div className="mt-2 text-2xl font-bold text-violet-900">{inr(pending.amt)}</div>
          <div className="text-xs text-violet-800/70">{pending.n} payment note{pending.n === 1 ? '' : 's'} →</div>
        </Link>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-600">Daily in vs out</h2>
            <div className="flex gap-3 text-xs"><span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />In</span><span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-rose-400" />Out</span></div>
          </div>
          {days.length ? (
            <div className="flex h-44 items-end gap-1">
              {days.map(([d, v]) => (
                <div key={d} className="group relative flex h-full flex-1 flex-col items-center justify-end">
                  <div className="pointer-events-none absolute -top-10 z-10 hidden whitespace-nowrap rounded bg-ink px-2 py-1 text-xs text-white group-hover:block">{fmtDate(d)}<br />In {inr(v.in)} · Out {inr(v.out)}</div>
                  <div className="flex min-h-0 w-full flex-1 items-end justify-center gap-0.5">
                    <div className="w-1/2 max-w-3 rounded-t bg-emerald-500" style={{ height: `${(v.in / maxDay) * 100}%`, minHeight: v.in ? 3 : 0 }} />
                    <div className="w-1/2 max-w-3 rounded-t bg-rose-400" style={{ height: `${(v.out / maxDay) * 100}%`, minHeight: v.out ? 3 : 0 }} />
                  </div>
                  <span className="mt-1 text-[10px] text-slate-400">{new Date(d).getDate()}</span>
                </div>
              ))}
            </div>
          ) : <p className="py-14 text-center text-sm text-slate-400">No entries in this period.</p>}
        </div>
        <div className="card space-y-5 p-5">
          <div><h2 className="mb-3 text-sm font-semibold text-slate-600">Expenses by category</h2><Bar list={byCat('out')} color="bg-rose-400" /></div>
          <div><h2 className="mb-3 text-sm font-semibold text-slate-600">Income by category</h2><Bar list={byCat('in')} color="bg-emerald-500" /></div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-4">
          <div className="inline-flex rounded-lg border border-slate-300 text-sm">
            {([['', 'All'], ['in', 'Money in'], ['out', 'Money out']] as const).map(([k, l]) => (
              <button key={k} onClick={() => setDir(k)} className={`px-3 py-1.5 ${dir === k ? 'bg-ink text-white' : 'hover:bg-slate-50'}`}>{l}</button>
            ))}
          </div>
          <select className="input w-auto" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">All sources</option>{Object.entries(SOURCE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <div className="relative ml-auto"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input w-72 pl-9" placeholder="Search category, party, AWB, reference…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        </div>
        {!shown.length ? (
          <div className="p-6"><Empty icon={<Wallet size={22} />} title="No entries" text="Booking payments appear here automatically. Add rent, fuel, salaries and other expenses with Add entry." /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px]">
              <thead className="bg-slate-50"><tr><th className="th">Date</th><th className="th">Details</th><th className="th">Category</th><th className="th">Method</th><th className="th">Source</th><th className="th text-right">Amount</th><th className="th" /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="td whitespace-nowrap text-slate-500">{fmtDate(r.entry_date)}</td>
                    <td className="td">
                      <div className="font-medium">{r.party || '—'}</div>
                      <div className="text-xs text-slate-500">{r.shipment_id ? <Link className="text-brand-600 hover:underline" to={`/shipments/${r.shipment_id}`}>{r.description}</Link> : r.description}</div>
                    </td>
                    <td className="td">{r.category}</td>
                    <td className="td text-slate-600">{r.method}{r.reference && <div className="text-xs text-slate-400">{r.reference}</div>}</td>
                    <td className="td"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${SOURCE[r.source].cls}`}>{SOURCE[r.source].label}</span></td>
                    <td className={`td whitespace-nowrap text-right text-base font-semibold ${r.direction === 'in' ? 'text-emerald-700' : 'text-rose-700'}`}>{r.direction === 'in' ? '+' : '−'}{inr(r.amount)}</td>
                    <td className="td text-right">{canEdit && r.source === 'manual' && <button className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-600" onClick={() => setEdit(r)}><Pencil size={16} /></button>}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50 text-sm font-semibold">
                <tr><td className="td" colSpan={5}>{shown.length} entries</td>
                  <td className="td text-right">{(() => { const n = sum('in', shown) - sum('out', shown); return <span className={n >= 0 ? 'text-emerald-700' : 'text-rose-700'}>{n >= 0 ? '+' : '−'}{inr(Math.abs(n))}</span> })()}</td><td /></tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
      {edit && <EntryDrawer entry={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load() }} />}
    </div>
  )
}