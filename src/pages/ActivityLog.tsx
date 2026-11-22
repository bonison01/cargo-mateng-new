// /home/claude/cargoflow/src/pages/ActivityLog.tsx
import { Ic } from '../components/icons'
import { Fragment, useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDateTime } from '../lib/charges'
import type { Activity } from '../lib/types'
import { Spinner } from '../components/ui'

const ACTION_STYLE: Record<string, string> = {
  created: 'bg-emerald-100 text-emerald-700', updated: 'bg-sky-100 text-sky-700', deleted: 'bg-red-100 text-red-700',
  login: 'bg-slate-100 text-slate-600', logout: 'bg-slate-100 text-slate-600', printed: 'bg-violet-100 text-violet-700',
}
const ENTITIES = ['shipment', 'shipment_event', 'payment', 'bag', 'customer', 'user', 'attendance', 'location', 'settings', 'zone', 'rate_card', 'charge_rule']
const ENTITY_LABEL: Record<string, string> = { shipment_event: 'status update', rate_card: 'rate card', charge_rule: 'charge rule' }
const HIDE_FIELDS = new Set(['updated_at', 'created_at', 'finalized_by'])

export function entityLink(a: Pick<Activity, 'entity' | 'entity_id'>) {
  if (!a.entity_id) return null
  if (['shipment', 'shipment_event'].includes(a.entity) || (a.entity === 'payment' && (a as Activity).entity_label)) return `/shipments/${a.entity_id}`
  if (a.entity === 'bag') return `/bags/${a.entity_id}`
  if (a.entity === 'customer') return `/customers/${a.entity_id}`
  return null
}
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v))

export function Changes({ a }: { a: Activity }) {
  if (!a.changes) return <p className="text-xs text-slate-400">No field details.</p>
  const entries = Object.entries(a.changes).filter(([k]) => !HIDE_FIELDS.has(k))
  const isDiff = a.action === 'updated'
  return (
    <table className="w-full text-xs">
      <tbody className="divide-y divide-slate-100">
        {entries.map(([k, v]) => (
          <tr key={k}>
            <td className="w-48 py-1 pr-3 font-mono text-slate-500">{k}</td>
            {isDiff
              ? <td className="py-1"><span className="text-red-600 line-through">{show((v as { from: unknown }).from)}</span> → <span className="text-emerald-700">{show((v as { to: unknown }).to)}</span></td>
              : <td className="py-1">{show(v)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default function ActivityLog() {
  const { hasJob } = useAuth()
  const all = hasJob('admin', 'audit')
  const [rows, setRows] = useState<Activity[] | null>(null)
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(0)
  const [q, setQ] = useState('')
  const [who, setWho] = useState('')
  const [entity, setEntity] = useState('')
  const [action, setAction] = useState('')
  const [from, setFrom] = useState(new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10))
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10))
  const [open, setOpen] = useState<number | null>(null)
  const PAGE = 50

  const build = useCallback(() => {
    let qb = supabase.from('activity_log').select('*', { count: 'exact' })
    if (from) qb = qb.gte('at', new Date(`${from}T00:00:00+05:30`).toISOString())
    if (to) qb = qb.lt('at', new Date(new Date(`${to}T00:00:00+05:30`).getTime() + 864e5).toISOString())
    if (entity) qb = qb.eq('entity', entity)
    if (action) qb = qb.eq('action', action)
    const w = who.trim().replace(/[%,()]/g, '')
    if (w) qb = qb.ilike('user_name', `%${w}%`)
    const t = q.trim().replace(/[%,()]/g, '')
    if (t) qb = qb.or(`entity_label.ilike.%${t}%,summary.ilike.%${t}%`)
    return qb.order('at', { ascending: false })
  }, [from, to, entity, action, who, q])

  const load = useCallback(async () => {
    const { data, count } = await build().range(page * PAGE, page * PAGE + PAGE - 1)
    setRows((data as Activity[]) ?? []); setCount(count ?? 0)
  }, [build, page])
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t) }, [load])
  useEffect(() => setPage(0), [from, to, entity, action, who, q])

  async function exportCsv() {
    const { data } = await build().limit(10000)
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const lines = ['Time,User,Action,Type,Reference,Summary', ...((data as Activity[]) ?? []).map((a) =>
      [fmtDateTime(a.at), a.user_name, a.action, a.entity, a.entity_label, a.summary].map(esc).join(','))]
    const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }))
    el.download = `activity-${from}-to-${to}.csv`; el.click()
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{all ? 'Activity log' : 'My activity'}</h1>
          <p className="text-sm text-slate-500">{all ? 'Who did what, and when, across the company.' : 'Your own actions. Ask an admin for the Activity Log permission to see everyone.'}</p>
        </div>
        <button className="btn-ghost" onClick={exportCsv}><Ic.Download /> CSV</button>
      </div>

      <div className="card grid gap-3 p-4 sm:grid-cols-6">
        <input className="input sm:col-span-2" placeholder="Search AWB, bag code, customer, summary…" value={q} onChange={(e) => setQ(e.target.value)} />
        {all ? <input className="input" placeholder="User name" value={who} onChange={(e) => setWho(e.target.value)} /> : <div className="hidden sm:block" />}
        <select className="input" value={entity} onChange={(e) => setEntity(e.target.value)}>
          <option value="">All types</option>{ENTITIES.map((x) => <option key={x} value={x}>{ENTITY_LABEL[x] ?? x}</option>)}
        </select>
        <select className="input" value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">All actions</option>{Object.keys(ACTION_STYLE).map((x) => <option key={x}>{x}</option>)}
        </select>
        <div className="flex gap-1">
          <input className="input px-2" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input className="input px-2" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>

      <div className="card overflow-x-auto">
        {!rows ? <Spinner /> : (
          <table className="w-full min-w-[860px]">
            <thead className="bg-slate-50"><tr>
              <th className="th">When</th>{all && <th className="th">Who</th>}<th className="th">Action</th><th className="th">What</th><th className="th">Details</th><th className="th" />
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((a) => {
                const link = entityLink(a)
                return (
                  <Fragment key={a.id}>
                    <tr className="hover:bg-slate-50">
                      <td className="td whitespace-nowrap text-xs text-slate-500">{fmtDateTime(a.at)}</td>
                      {all && <td className="td font-medium">{a.user_name ?? 'system'}</td>}
                      <td className="td"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ACTION_STYLE[a.action] ?? 'bg-slate-100'}`}>{a.action}</span></td>
                      <td className="td">
                        <span className="text-xs uppercase text-slate-400">{ENTITY_LABEL[a.entity] ?? a.entity}</span>{' '}
                        {link ? <Link to={link} className="font-mono text-brand-600">{a.entity_label}</Link> : <span className="font-mono">{a.entity_label}</span>}
                      </td>
                      <td className="td max-w-md truncate text-slate-700" title={a.summary ?? ''}>{a.summary}</td>
                      <td className="td text-right">{a.changes && <button className="text-xs text-brand-600" onClick={() => setOpen(open === a.id ? null : a.id)}>{open === a.id ? 'Hide' : 'Changes'}</button>}</td>
                    </tr>
                    {open === a.id && <tr><td colSpan={all ? 6 : 5} className="bg-slate-50 px-6 py-3"><Changes a={a} /></td></tr>}
                  </Fragment>
                )
              })}
              {!rows.length && <tr><td colSpan={6} className="p-10 text-center text-sm text-slate-400">No activity in this range.</td></tr>}
            </tbody>
          </table>
        )}
        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
          <span>{count} entries</span>
          <div className="flex gap-2">
            <button className="btn-ghost btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>← Prev</button>
            <button className="btn-ghost btn-sm" disabled={(page + 1) * PAGE >= count} onClick={() => setPage(page + 1)}>Next →</button>
          </div>
        </div>
      </div>
    </div>
  )
}