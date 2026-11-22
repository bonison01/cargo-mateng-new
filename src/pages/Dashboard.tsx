// /home/claude/cargoflow/src/pages/Dashboard.tsx
import { Ic } from '../components/icons'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { inr, fmtDate } from '../lib/charges'
import { STATUSES, type Shipment } from '../lib/types'
import { Spinner, StatusBadge } from '../components/ui'

interface Stats {
  total: number; today: number; in_transit: number; delivered: number
  pending_pickup: number; exceptions: number; month_revenue: number; cod_pending: number; outstanding?: number; overdue?: number
  by_status: Record<string, number>; by_mode: Record<string, number>
  daily: { day: string; count: number; revenue: number }[]
}

function Kpi({ label, value, hint, tone = 'text-ink' }: { label: string; value: string | number; hint?: string; tone?: string }) {
  return (
    <div className="card p-5">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-2 text-2xl font-bold ${tone}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-400">{hint}</div>}
    </div>
  )
}

export default function Dashboard() {
  const { hasJob, profile } = useAuth()
  const [stats, setStats] = useState<Stats | null>(null)
  const [recent, setRecent] = useState<Shipment[]>([])
  const [error, setError] = useState('')
  const showMoney = hasJob('accounts', 'reports')

  useEffect(() => {
    supabase.rpc('dashboard_stats').then(({ data, error }) => (error ? setError(error.message) : setStats(data as Stats)))
    supabase.from('shipments').select('*').order('created_at', { ascending: false }).limit(8)
      .then(({ data }) => setRecent((data as Shipment[]) ?? []))
  }, [])

  if (error) return <p className="text-red-600">{error}</p>
  if (!stats) return <Spinner />

  const maxDay = Math.max(1, ...stats.daily.map((d) => d.count))
  const totalStatus = Math.max(1, Object.values(stats.by_status).reduce((a, b) => a + b, 0))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Dashboard</h1>
          <p className="text-sm text-slate-500">Good to see you, {profile?.full_name?.split(' ')[0] ?? 'there'}.</p>
        </div>
        <div className="flex gap-2">
          {hasJob('booking', 'quick_booking') && <Link to="/quick-booking" className="btn-primary"><Ic.Quick /> Quick booking</Link>}
          {hasJob('booking') && <Link to="/shipments/new" className="btn-ghost"><Ic.Plus /> Full booking</Link>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Booked today" value={stats.today} hint={`${stats.total} shipments all-time`} />
        <Kpi label="Awaiting pickup" value={stats.pending_pickup} tone="text-slate-700" />
        <Kpi label="In transit" value={stats.in_transit} tone="text-blue-700" />
        <Kpi label="Delivered" value={stats.delivered} tone="text-emerald-700" />
        <Kpi label="Exceptions" value={stats.exceptions} hint="On hold + RTO" tone="text-amber-700" />
        {showMoney && <Kpi label="Revenue this month" value={inr(stats.month_revenue)} hint="Excl. cancelled" />}
        {showMoney && <Kpi label="COD to collect" value={inr(stats.cod_pending)} hint="Undelivered COD" />}
        {showMoney && stats.outstanding !== undefined && (
          <Link to="/customers" className="block"><Kpi label="Payment dues" value={inr(stats.outstanding)} hint={`Overdue ${inr(stats.overdue ?? 0)} · view customers →`} tone="text-amber-700" /></Link>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <h2 className="mb-4 text-sm font-semibold text-slate-600">Bookings — last 14 days</h2>
          <div className="flex h-48 items-end gap-1.5">
            {stats.daily.map((d) => (
              <div key={d.day} className="group relative flex flex-1 flex-col items-center justify-end">
                <div className="pointer-events-none absolute -top-8 hidden whitespace-nowrap rounded bg-ink px-2 py-1 text-xs text-white group-hover:block">
                  {d.count} · {fmtDate(d.day)}{showMoney ? ` · ${inr(d.revenue)}` : ''}
                </div>
                <div className="w-full rounded-t bg-brand-500/80 hover:bg-brand-600" style={{ height: `${(d.count / maxDay) * 100}%`, minHeight: d.count ? 4 : 1 }} />
                <span className="mt-1 text-[10px] text-slate-400">{new Date(d.day).getDate()}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card p-5">
          <h2 className="mb-4 text-sm font-semibold text-slate-600">By status</h2>
          <div className="space-y-2.5">
            {STATUSES.filter((s) => stats.by_status[s]).map((s) => (
              <div key={s}>
                <div className="mb-1 flex justify-between text-xs"><StatusBadge status={s} /><span className="font-medium">{stats.by_status[s]}</span></div>
                <div className="h-1.5 rounded bg-slate-100"><div className="h-1.5 rounded bg-brand-500" style={{ width: `${(stats.by_status[s] / totalStatus) * 100}%` }} /></div>
              </div>
            ))}
            {Object.keys(stats.by_status).length === 0 && <p className="text-sm text-slate-400">No shipments yet.</p>}
          </div>
          <h2 className="mb-2 mt-6 text-sm font-semibold text-slate-600">By mode</h2>
          <div className="flex flex-wrap gap-2">
            {Object.entries(stats.by_mode).map(([m, c]) => (
              <span key={m} className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs">{m}: <b>{c}</b></span>
            ))}
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between p-5 pb-3">
          <h2 className="text-sm font-semibold text-slate-600">Recent bookings</h2>
          <Link to="/shipments" className="text-sm text-brand-600">View all →</Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50"><tr><th className="th">AWB</th><th className="th">Route</th><th className="th">Mode</th><th className="th">Status</th><th className="th">Booked</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {recent.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="td"><Link className="font-mono font-medium text-brand-600" to={`/shipments/${s.id}`}>{s.awb_number}</Link></td>
                  <td className="td">{s.sender_city} → {s.receiver_city}</td>
                  <td className="td">{s.transport_mode}</td>
                  <td className="td"><StatusBadge status={s.status} /></td>
                  <td className="td">{fmtDate(s.booking_date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}