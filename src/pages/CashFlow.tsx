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
  expense_note: { label: 'Expense note', cls: 'bg-orange-50 text-orange-700' },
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
  const [pending, setPending] = useState({ n: 0, amt: 0, ex: 0 })
  const [edit, setEdit] = useState<Partial<CashEntry> | null>(null)
  const [f, t] = range(preset, from, to)

  const load = useCallback(async () => {
    let qb = supabase.from('cash_entries').select('*').order('entry_date', { ascending: false }).order('created_at', { ascending: false }).limit(2000)
    if (f) qb = qb.gte('entry_date', f)
    if (t) qb = qb.lte('entry_date', t)
    if (loc) qb = qb.eq('location_id', loc)
    const { data } = await qb
    setRows((data as CashEntry[]) ?? [])
    const [{ data: pn }, { data: en }] = await Promise.all([
      supabase.from('payment_notes').select('amount').eq('status', 'pending'),
      supabase.from('expense_notes').select('amount').eq('status', 'pending'),
    ])
    const list = (pn as { amount: number }[]) ?? []; const ex = (en as { amount: number }[]) ?? []
    setPending({ n: list.length, ex: ex.length, amt: [...list, ...ex].reduce((a, x) => a + Number(x.amount), 0) })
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

  // phone list: entries grouped by date
  const groups = shown.reduce<[string, CashEntry[]][]>((acc, r) => {
    const last = acc[acc.length - 1]
    if (last && last[0] === r.entry_date) last[1].push(r); else acc.push([r.entry_date, [r]])
    return acc
  }, [])
  const shownNet = sum('in', shown) - sum('out', shown)

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1>Cash flow</h1>
          <p className="truncate text-sm text-slate-500">Booking payments, approved notes and paid dockets come in automatically.</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button className="btn-ghost px-3" onClick={exportCsv} title="Download CSV"><Download size={16} /><span className="hidden sm:inline">CSV</span></button>
          {canEdit && <button className="btn-primary" onClick={() => setEdit({})}><Plus size={16} /> <span className="hidden sm:inline">Add entry</span><span className="sm:hidden">Add</span></button>}
        </div>
      </div>

      {/* period */}
      <div className="space-y-2">
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
          {(Object.keys(PRESETS) as Preset[]).map((p) => (
            <button key={p} onClick={() => setPreset(p)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition ${preset === p ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300'}`}>{PRESETS[p]}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {preset === 'custom' && (
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
              <input className="input sm:w-auto" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              <input className="input sm:w-auto" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
          )}
          {myLocations.length > 1 && (
            <select className="input w-full sm:w-auto" value={loc} onChange={(e) => setLoc(e.target.value)}><option value="">All locations</option>{myLocations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          )}
          {f && <span className="text-sm text-slate-500">{fmtDate(f)} – {fmtDate(t)}</span>}
        </div>
      </div>

      {/* totals */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-4 lg:p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-800 sm:text-sm"><ArrowDownLeft size={16} /> Money in</div>
          <div className="mt-1.5 text-lg font-bold tabular-nums text-emerald-900 sm:text-2xl">{inr(inAmt)}</div>
          <div className="truncate text-[11px] text-emerald-800/70 sm:text-xs">{inr(fromBookings)} from bookings</div>
        </div>
        <div className="rounded-2xl border border-rose-100 bg-rose-50 p-4 lg:p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-rose-800 sm:text-sm"><ArrowUpRight size={16} /> Money out</div>
          <div className="mt-1.5 text-lg font-bold tabular-nums text-rose-900 sm:text-2xl">{inr(outAmt)}</div>
          <div className="text-[11px] text-rose-800/70 sm:text-xs">{all.filter((r) => r.direction === 'out').length} expenses</div>
        </div>
        <div className="card p-4 lg:p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 sm:text-sm"><Scale size={16} /> Net</div>
          <div className={`mt-1.5 text-lg font-bold tabular-nums sm:text-2xl ${net >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{net < 0 ? '−' : ''}{inr(Math.abs(net))}</div>
          <div className="text-[11px] text-slate-500 sm:text-xs">in − out</div>
        </div>
        <Link to={pending.ex > 0 || pending.n === 0 ? '/expense-notes' : '/payment-notes'} className="rounded-2xl border border-violet-100 bg-violet-50 p-4 transition hover:shadow-md lg:p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-violet-800 sm:text-sm"><Wallet size={16} /> To approve</div>
          <div className="mt-1.5 text-lg font-bold tabular-nums text-violet-900 sm:text-2xl">{inr(pending.amt)}</div>
          <div className="text-[11px] text-violet-800/70 sm:text-xs">{pending.ex} expense{pending.ex === 1 ? '' : 's'} · {pending.n} payment note{pending.n === 1 ? '' : 's'} →</div>
        </Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-3 lg:gap-5">
        <div className="card p-4 sm:p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-600">Daily in vs out</h2>
            <div className="flex gap-3 text-xs"><span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />In</span><span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-rose-400" />Out</span></div>
          </div>
          {days.length ? (
            <div className="flex h-36 items-end gap-1 sm:h-44">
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
        <div className="card grid gap-5 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-1">
          <div><h2 className="mb-3 text-sm font-semibold text-slate-600">Expenses by category</h2><Bar list={byCat('out')} color="bg-rose-400" /></div>
          <div><h2 className="mb-3 text-sm font-semibold text-slate-600">Income by category</h2><Bar list={byCat('in')} color="bg-emerald-500" /></div>
        </div>
      </div>

      {/* entries */}
      <div className="card overflow-hidden">
        <div className="space-y-2 border-b border-slate-100 p-3 sm:flex sm:flex-wrap sm:items-center sm:gap-2 sm:space-y-0 sm:p-4">
          <div className="flex gap-2">
            <div className="grid flex-1 grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 text-sm sm:flex-none">
              {([['', 'All'], ['in', 'In'], ['out', 'Out']] as const).map(([k, l]) => (
                <button key={k} onClick={() => setDir(k)} className={`rounded-lg px-3 py-1.5 font-medium ${dir === k ? 'bg-white text-ink shadow-sm' : 'text-slate-500'}`}>{l}</button>
              ))}
            </div>
            <select className="input w-auto" value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">All sources</option>{Object.entries(SOURCE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
          <div className="relative sm:ml-auto sm:w-72"><Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="Search party, category, AWB…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        </div>
        {!shown.length ? (
          <div className="p-6"><Empty icon={<Wallet size={22} />} title="No entries" text="Booking payments appear here automatically. Add rent, fuel, salaries and other expenses with Add entry." /></div>
        ) : (
          <>
            <table className="hidden w-full lg:table">
              <thead><tr><th className="th pl-5">Date</th><th className="th">Details</th><th className="th">Category</th><th className="th">Method</th><th className="th">Source</th><th className="th text-right">Amount</th><th className="th pr-5" /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td className="td whitespace-nowrap pl-5 text-slate-500">{fmtDate(r.entry_date)}</td>
                    <td className="td">
                      <div className="font-medium">{r.party || '—'}</div>
                      <div className="text-xs text-slate-500">{r.shipment_id ? <Link className="text-brand-600 hover:underline" to={`/shipments/${r.shipment_id}`}>{r.description}</Link> : r.description}</div>
                    </td>
                    <td className="td">{r.category}</td>
                    <td className="td text-slate-600">{r.method}{r.reference && <div className="text-xs text-slate-400">{r.reference}</div>}</td>
                    <td className="td"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${SOURCE[r.source].cls}`}>{SOURCE[r.source].label}</span></td>
                    <td className={`td whitespace-nowrap text-right text-base font-semibold tabular-nums ${r.direction === 'in' ? 'text-emerald-700' : 'text-rose-700'}`}>{r.direction === 'in' ? '+' : '−'}{inr(r.amount)}</td>
                    <td className="td pr-5 text-right">{canEdit && r.source === 'manual' && <button className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-600" onClick={() => setEdit(r)}><Pencil size={16} /></button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* phones: grouped by day */}
            <div className="lg:hidden">
              {groups.map(([d, list]) => (
                <div key={d}>
                  <div className="sticky top-14 z-10 flex justify-between bg-slate-50/95 px-4 py-1.5 text-xs font-medium text-slate-500 backdrop-blur">
                    <span>{fmtDate(d)}</span>
                    <span className="tabular-nums">{(() => { const n = sum('in', list) - sum('out', list); return `${n >= 0 ? '+' : '−'}${inr(Math.abs(n))}` })()}</span>
                  </div>
                  <ul className="divide-y divide-slate-100">
                    {list.map((r) => {
                      const editable = canEdit && r.source === 'manual'
                      const body = (
                        <>
                          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${r.direction === 'in' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                            {r.direction === 'in' ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{r.party || r.category}</span>
                            <span className="block truncate text-xs text-slate-500">{r.category} · {r.method}{r.description ? ` · ${r.description}` : ''}</span>
                          </span>
                          <span className="shrink-0 text-right">
                            <span className={`block text-sm font-semibold tabular-nums ${r.direction === 'in' ? 'text-emerald-700' : 'text-rose-700'}`}>{r.direction === 'in' ? '+' : '−'}{inr(r.amount)}</span>
                            <span className={`mt-0.5 inline-block rounded-full px-1.5 text-[10px] font-medium ${SOURCE[r.source].cls}`}>{SOURCE[r.source].label}</span>
                          </span>
                        </>
                      )
                      return (
                        <li key={r.id}>
                          {editable
                            ? <button onClick={() => setEdit(r)} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-slate-50">{body}</button>
                            : r.shipment_id
                              ? <Link to={`/shipments/${r.shipment_id}`} className="flex items-center gap-3 px-4 py-3 active:bg-slate-50">{body}</Link>
                              : <div className="flex items-center gap-3 px-4 py-3">{body}</div>}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
            </div>

            <div className="flex justify-between border-t border-slate-100 bg-slate-50 px-4 py-3 text-sm font-semibold lg:px-5">
              <span>{shown.length} entries</span>
              <span className={shownNet >= 0 ? 'text-emerald-700' : 'text-rose-700'}>{shownNet >= 0 ? '+' : '−'}{inr(Math.abs(shownNet))}</span>
            </div>
          </>
        )}
      </div>
      {edit && <EntryDrawer entry={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load() }} />}
    </div>
  )
}