// /home/claude/cargoflow/src/pages/Customers.tsx
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertTriangle, Building2, ChevronRight, Phone, Plus, Search, User, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { inr } from '../lib/charges'
import type { CustomerBalance } from '../lib/types'
import { Spinner } from '../components/ui'
import CustomerFormModal from '../components/CustomerFormModal'

type Tab = 'all' | 'due' | 'overdue' | 'B2B' | 'B2C'
const TABS: { key: Tab; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'due', label: 'With dues' }, { key: 'overdue', label: 'Overdue' }, { key: 'B2B', label: 'B2B' }, { key: 'B2C', label: 'B2C' },
]

export default function Customers() {
  const { hasJob } = useAuth()
  const nav = useNavigate()
  const [rows, setRows] = useState<CustomerBalance[] | null>(null)
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<Tab>('all')
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    let qb = supabase.from('customer_balances').select('*').order('due', { ascending: false }).limit(500)
    const term = q.trim().replace(/[%,()]/g, '')
    if (term) qb = qb.or(`name.ilike.%${term}%,company.ilike.%${term}%,phone.ilike.%${term}%,customer_code.ilike.%${term}%,gstin.ilike.%${term}%,city.ilike.%${term}%`)
    const { data } = await qb
    setRows((data as CustomerBalance[]) ?? [])
  }, [q])
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t) }, [load])

  const all = rows ?? []
  const totals = all.reduce((a, r) => ({ due: a.due + Math.max(0, Number(r.due)), overdue: a.overdue + Number(r.overdue) }), { due: 0, overdue: 0 })
  const match = (c: CustomerBalance, t: Tab) =>
    t === 'all' ? true : t === 'due' ? Number(c.due) > 0 : t === 'overdue' ? Number(c.overdue) > 0 : c.customer_type === t
  const list = all.filter((c) => match(c, tab))

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1>Customers & dues</h1>
          <p className="text-sm text-slate-500">{all.length} customers</p>
        </div>
        {hasJob('booking', 'accounts') && <button className="btn-primary shrink-0" onClick={() => setCreating(true)}><Plus size={16} /> <span className="hidden sm:inline">New customer</span><span className="sm:hidden">New</span></button>}
      </div>

      {/* totals */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Outstanding" value={inr(totals.due)} tone="text-amber-700" onClick={() => setTab('due')} />
        <Kpi label="Overdue" value={inr(totals.overdue)} tone="text-red-600" onClick={() => setTab('overdue')} />
        <Kpi label="B2B accounts" value={String(all.filter((c) => c.customer_type === 'B2B').length)} className="hidden lg:block" />
        <Kpi label="Over credit limit" value={String(all.filter((c) => Number(c.credit_limit) > 0 && Number(c.due) > Number(c.credit_limit)).length)} className="hidden lg:block" />
      </div>

      {/* tabs + search */}
      <div className="space-y-3">
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
          {TABS.map((t) => (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition ${tab === t.key ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300'}`}>
              {t.label}<span className={`text-xs ${tab === t.key ? 'text-white/70' : 'text-slate-400'}`}>{all.filter((c) => match(c, t.key)).length}</span>
            </button>
          ))}
        </div>
        <div className="relative">
          <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-10 pr-9" placeholder="Search name, company, phone, GSTIN, code, city…" value={q} onChange={(e) => setQ(e.target.value)} />
          {q && <button className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400" onClick={() => setQ('')}><X size={16} /></button>}
        </div>
      </div>

      <div className="card overflow-hidden">
        {!rows ? <div className="p-10"><Spinner /></div> : !list.length ? (
          <div className="p-14 text-center">
            <Building2 size={36} className="mx-auto text-slate-300" />
            <div className="mt-3 font-medium">No customers here</div>
            <div className="text-sm text-slate-500">Tick “Save as customer” on a booking, or add one with New.</div>
          </div>
        ) : (
          <>
            {/* desktop */}
            <table className="hidden w-full lg:table">
              <thead><tr>
                <th className="th pl-5">Customer</th><th className="th">Contact</th><th className="th">GSTIN</th><th className="th text-right">Invoices</th>
                <th className="th text-right">Billed</th><th className="th text-right">Paid</th><th className="th text-right">Due</th><th className="th pr-5 text-right">Credit</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {list.map((c) => {
                  const over = Number(c.credit_limit) > 0 && Number(c.due) > Number(c.credit_limit)
                  return (
                    <tr key={c.id} className="cursor-pointer" onClick={() => nav(`/customers/${c.id}`)}>
                      <td className="td pl-5">
                        <Link to={`/customers/${c.id}`} className="font-semibold hover:text-brand-600">{c.company || c.name}</Link>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500"><Code c={c.customer_code} /> <TypeTag t={c.customer_type} />{!c.is_active && <span>· inactive</span>}</div>
                      </td>
                      <td className="td">{c.name}<div className="text-xs text-slate-500">{c.phone} · {c.city}</div></td>
                      <td className="td font-mono text-xs">{c.gstin || '—'}</td>
                      <td className="td text-right tabular-nums">{c.invoice_count}</td>
                      <td className="td text-right tabular-nums">{inr(c.billed)}</td>
                      <td className="td text-right tabular-nums text-emerald-700">{inr(c.paid)}</td>
                      <td className="td text-right tabular-nums">
                        <b className={Number(c.due) > 0 ? 'text-amber-700' : 'text-slate-400'}>{inr(c.due)}</b>
                        {Number(c.overdue) > 0 && <div className="text-xs font-medium text-red-600">Overdue {inr(c.overdue)}</div>}
                      </td>
                      <td className="td pr-5 text-right text-xs">
                        {Number(c.credit_limit) > 0 ? inr(c.credit_limit) : 'No limit'}<div className="text-slate-500">{c.credit_days} days</div>
                        {over && <div className="font-semibold text-red-600">Over limit</div>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>

            {/* phones */}
            <ul className="divide-y divide-slate-100 lg:hidden">
              {list.map((c) => {
                const over = Number(c.credit_limit) > 0 && Number(c.due) > Number(c.credit_limit)
                return (
                  <li key={c.id}>
                    <Link to={`/customers/${c.id}`} className="flex items-center gap-3 px-4 py-3.5 active:bg-slate-50">
                      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${c.customer_type === 'B2B' ? 'bg-violet-50 text-violet-700' : 'bg-slate-100 text-slate-500'}`}>
                        {c.customer_type === 'B2B' ? <Building2 size={18} /> : <User size={18} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5"><span className="truncate font-medium">{c.company || c.name}</span><Code c={c.customer_code} /></span>
                        <span className="flex items-center gap-1 truncate text-xs text-slate-500"><Phone size={11} /> {c.phone}{c.city && ` · ${c.city}`}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className={`block text-sm font-semibold tabular-nums ${Number(c.due) > 0 ? 'text-amber-700' : 'text-slate-400'}`}>{inr(c.due)}</span>
                        {Number(c.overdue) > 0 ? <span className="block text-[11px] font-medium text-red-600">Overdue {inr(c.overdue)}</span>
                          : over ? <span className="flex items-center justify-end gap-0.5 text-[11px] text-red-600"><AlertTriangle size={11} /> Over limit</span>
                            : <span className="block text-[11px] text-slate-400">{c.invoice_count} invoices</span>}
                      </span>
                      <ChevronRight size={16} className="shrink-0 text-slate-300" />
                    </Link>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </div>
      {creating && <CustomerFormModal onClose={() => setCreating(false)} onSaved={(id) => nav(`/customers/${id}`)} />}
    </div>
  )
}

/** Customer code chip: the code used as "Vendor code" in bulk upload. */
const Code = ({ c }: { c?: string | null }) => c ? <span className="shrink-0 rounded bg-slate-100 px-1.5 py-px font-mono text-[10px] font-semibold tracking-wide text-slate-700 ring-1 ring-slate-200" title="Customer code (use as Vendor code in bulk upload)">{c}</span> : null

const TypeTag = ({ t }: { t: string }) => <span className={`rounded px-1.5 py-px text-[10px] font-semibold ${t === 'B2B' ? 'bg-violet-50 text-violet-700' : 'bg-slate-100 text-slate-600'}`}>{t}</span>

function Kpi({ label, value, tone = '', onClick, className = '' }: { label: string; value: string; tone?: string; onClick?: () => void; className?: string }) {
  const C = onClick ? 'button' : 'div'
  return (
    <C onClick={onClick} className={`card p-4 text-left ${onClick ? 'transition hover:ring-2 hover:ring-brand-100' : ''} ${className}`}>
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`mt-1 text-lg font-semibold tabular-nums sm:text-xl ${tone}`}>{value}</div>
    </C>
  )
}