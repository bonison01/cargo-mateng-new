// /home/claude/cargoflow/src/pages/Customers.tsx
import { Ic } from '../components/icons'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { inr } from '../lib/charges'
import type { CustomerBalance } from '../lib/types'
import { Spinner } from '../components/ui'
import CustomerFormModal from '../components/CustomerFormModal'

export default function Customers() {
  const { hasJob } = useAuth()
  const nav = useNavigate()
  const [rows, setRows] = useState<CustomerBalance[] | null>(null)
  const [q, setQ] = useState('')
  const [type, setType] = useState('')
  const [dueOnly, setDueOnly] = useState(false)
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    let qb = supabase.from('customer_balances').select('*').order('due', { ascending: false }).limit(500)
    const term = q.trim().replace(/[%,()]/g, '')
    if (term) qb = qb.or(`name.ilike.%${term}%,company.ilike.%${term}%,phone.ilike.%${term}%,customer_code.ilike.%${term}%,gstin.ilike.%${term}%,city.ilike.%${term}%`)
    if (type) qb = qb.eq('customer_type', type)
    if (dueOnly) qb = qb.gt('due', 0)
    const { data } = await qb
    setRows((data as CustomerBalance[]) ?? [])
  }, [q, type, dueOnly])
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t) }, [load])

  const totals = (rows ?? []).reduce((a, r) => ({ due: a.due + Math.max(0, Number(r.due)), overdue: a.overdue + Number(r.overdue) }), { due: 0, overdue: 0 })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Customers</h1>
          <p className="text-sm text-slate-500">Outstanding <b className="text-ink">{inr(totals.due)}</b> · Overdue <b className="text-red-600">{inr(totals.overdue)}</b></p>
        </div>
        {hasJob('booking', 'accounts') && <button className="btn-primary" onClick={() => setCreating(true)}><Ic.Plus /> New customer</button>}
      </div>

      <div className="card flex flex-wrap items-center gap-3 p-4">
        <input className="input max-w-md flex-1" placeholder="Search name, company, phone, GSTIN, code, city…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input w-36" value={type} onChange={(e) => setType(e.target.value)}><option value="">B2B + B2C</option><option>B2B</option><option>B2C</option></select>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} /> With dues only</label>
      </div>

      <div className="card overflow-x-auto">
        {!rows ? <Spinner /> : (
          <table className="w-full min-w-[960px]">
            <thead className="bg-slate-50">
              <tr><th className="th">Customer</th><th className="th">Contact</th><th className="th">GSTIN</th><th className="th text-right">Invoices</th>
                <th className="th text-right">Billed</th><th className="th text-right">Paid</th><th className="th text-right">Due</th><th className="th text-right">Credit</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((c) => {
                const over = Number(c.credit_limit) > 0 && Number(c.due) > Number(c.credit_limit)
                return (
                  <tr key={c.id} className="cursor-pointer hover:bg-slate-50" onClick={() => nav(`/customers/${c.id}`)}>
                    <td className="td">
                      <Link to={`/customers/${c.id}`} className="font-semibold text-brand-600">{c.company || c.name}</Link>
                      <div className="text-xs text-slate-500">{c.customer_code} · <span className={c.customer_type === 'B2B' ? 'text-violet-700' : ''}>{c.customer_type}</span>{!c.is_active && ' · inactive'}</div>
                    </td>
                    <td className="td">{c.name}<div className="text-xs text-slate-500">{c.phone} · {c.city}</div></td>
                    <td className="td font-mono text-xs">{c.gstin || '—'}</td>
                    <td className="td text-right">{c.invoice_count}</td>
                    <td className="td text-right">{inr(c.billed)}</td>
                    <td className="td text-right text-emerald-700">{inr(c.paid)}</td>
                    <td className="td text-right">
                      <b className={Number(c.due) > 0 ? 'text-amber-700' : 'text-slate-400'}>{inr(c.due)}</b>
                      {Number(c.overdue) > 0 && <div className="text-xs font-medium text-red-600">Overdue {inr(c.overdue)}</div>}
                    </td>
                    <td className="td text-right text-xs">
                      {Number(c.credit_limit) > 0 ? inr(c.credit_limit) : 'No limit'}<div className="text-slate-500">{c.credit_days} days</div>
                      {over && <div className="font-semibold text-red-600">Over limit</div>}
                    </td>
                  </tr>
                )
              })}
              {!rows.length && <tr><td colSpan={8} className="p-10 text-center text-sm text-slate-400">No customers yet. Tick “Save as customer” on a booking, or add one here.</td></tr>}
            </tbody>
          </table>
        )}
      </div>
      {creating && <CustomerFormModal onClose={() => setCreating(false)} onSaved={(id) => nav(`/customers/${id}`)} />}
    </div>
  )
}