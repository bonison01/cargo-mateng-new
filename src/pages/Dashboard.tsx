// /home/claude/cargoflow/src/pages/Dashboard.tsx
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowRight, CheckCircle2, Clock, Hourglass, IndianRupee, Package, Plus, Truck, Wallet, Zap } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useNetwork } from '../lib/network'
import { inr, fmtDate } from '../lib/charges'
import { STATUSES, type Shipment } from '../lib/types'
import { Spinner, StatusBadge } from '../components/ui'

interface PendingRow {
  id: string; awb_number: string; booking_date: string; status: string; sender_city: string; receiver_city: string
  receiver_name: string; pieces: number; bag_code: string | null; bag_status: string | null; days: number
  is_third_party?: boolean; third_party_carrier?: string | null; third_party_awb?: string | null
}
/** Only the figures this user is allowed to see come back from the database. */
interface Stats {
  cards: string[]
  total?: number; today?: number; pending?: number; pending_split?: { not_bagged: number; at_origin: number; on_the_way: number; no_tracking?: number; with_carrier?: number }
  pending_list?: PendingRow[]; pending_pickup?: number; in_transit?: number; delivered?: number; exceptions?: number
  month_revenue?: number; cod_pending?: number; outstanding?: number; overdue?: number | null
  by_status?: Record<string, number>; by_mode?: Record<string, number>
  daily?: { day: string; count: number; revenue: number | null }[]
}

const cache: Partial<Record<'own' | 'tp', { stats: Stats; recent: Shipment[] }>> = {} // last figures per side, shown instantly, then refreshed

function Kpi({ label, value, hint, tone = 'text-ink', icon: I, to }: { label: string; value: string | number; hint?: string; tone?: string; icon: typeof Package; to?: string }) {
  const body = (
    <div className={`card h-full p-4 sm:p-5 ${to ? 'transition hover:ring-2 hover:ring-brand-100' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        <I size={17} className="shrink-0 text-slate-300" />
      </div>
      <div className={`mt-1.5 text-xl font-bold tabular-nums sm:text-2xl ${tone}`}>{value}</div>
      {hint && <div className="mt-0.5 truncate text-xs text-slate-400">{hint}</div>}
    </div>
  )
  return to ? <Link to={to} className="block">{body}</Link> : body
}

export default function Dashboard() {
  const { hasJob, profile } = useAuth()
  const { network, tp } = useNetwork()
  const [stats, setStats] = useState<Stats | null>(cache[network]?.stats ?? null)
  const [recent, setRecent] = useState<Shipment[]>(cache[network]?.recent ?? [])
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    setStats(cache[network]?.stats ?? null); setRecent(cache[network]?.recent ?? [])
    ;(async () => {
      // Figures for the side switched on in the header (own network / third party).
      const { data, error } = await supabase.rpc('dashboard_stats', { p_third_party: tp })
      if (!alive) return
      if (error) return setError(error.message)
      const st = data as Stats
      let rec: Shipment[] = []
      if (st.cards?.includes('recent')) {
        const r = await supabase.from('shipments').select('id, awb_number, sender_city, receiver_city, transport_mode, status, booking_date').eq('is_third_party', tp).order('created_at', { ascending: false }).limit(8)
        rec = (r.data as Shipment[]) ?? []
      }
      if (!alive) return
      cache[network] = { stats: st, recent: rec }
      setStats(st); setRecent(rec)
    })()
    return () => { alive = false }
  }, [network, tp])

  if (error) return <p className="text-red-600">{error}</p>
  if (!stats) return <Spinner />
  const on = (k: string) => stats.cards?.includes(k)
  const money = on('revenue')
  const daily = stats.daily ?? []
  const maxDay = Math.max(1, ...daily.map((d) => d.count))
  const byStatus = stats.by_status ?? {}
  const totalStatus = Math.max(1, Object.values(byStatus).reduce((a, b) => a + b, 0))
  const split = stats.pending_split

  const kpis = [
    on('today') && <Kpi key="today" icon={Plus} label="Booked today" value={stats.today ?? 0} hint={`${stats.total ?? 0} all-time`} />,
    on('pending') && <Kpi key="pending" icon={Hourglass} label="Pending" value={stats.pending ?? 0} tone="text-amber-700" hint={tp ? 'Not yet booked with the carrier' : 'Not yet at destination warehouse'} to="/shipments" />,
    on('pickup') && <Kpi key="pickup" icon={Clock} label="Awaiting pickup" value={stats.pending_pickup ?? 0} tone="text-slate-700" />,
    on('transit') && <Kpi key="transit" icon={Truck} label={tp ? 'Booked with carrier' : 'In transit'} value={stats.in_transit ?? 0} tone="text-blue-700" />,
    on('delivered') && <Kpi key="delivered" icon={CheckCircle2} label="Delivered" value={stats.delivered ?? 0} tone="text-emerald-700" />,
    on('exceptions') && <Kpi key="exceptions" icon={AlertTriangle} label="Exceptions" value={stats.exceptions ?? 0} hint="On hold + RTO" tone="text-rose-600" />,
    on('revenue') && <Kpi key="revenue" icon={IndianRupee} label="Revenue this month" value={inr(stats.month_revenue ?? 0)} hint="Excl. cancelled" />,
    on('cod') && <Kpi key="cod" icon={Wallet} label="COD to collect" value={inr(stats.cod_pending ?? 0)} hint="Undelivered COD" />,
    on('dues') && <Kpi key="dues" icon={Wallet} label="Payment dues" value={inr(stats.outstanding ?? 0)} hint={stats.overdue != null ? `Overdue ${inr(stats.overdue)}` : 'Third-party bookings'} tone="text-amber-700" to={tp ? '/shipments' : '/customers'} />,
  ].filter(Boolean)

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 lg:space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2">Dashboard{tp && <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-semibold text-white">Third party</span>}</h1>
          <p className="text-sm text-slate-500">Good to see you, {profile?.full_name?.split(' ')[0] ?? 'there'}.</p>
        </div>
        <div className="flex shrink-0 gap-2">
          {hasJob('booking', 'quick_booking') && <Link to="/quick-booking" className="btn-primary"><Zap size={16} /> <span className="hidden sm:inline">Quick booking</span><span className="sm:hidden">Book</span></Link>}
          {hasJob('booking') && <Link to="/shipments/new" className="btn-ghost hidden sm:inline-flex"><Plus size={16} /> Full booking</Link>}
        </div>
      </div>

      {kpis.length > 0 && <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">{kpis}</div>}

      {/* ── pending orders ── */}
      {on('pending_list') && (
        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
            <div>
              <h2 className="text-base font-semibold">Pending orders</h2>
              <p className="text-xs text-slate-500">{tp ? 'Taken by us, not yet booked with the carrier, oldest first' : 'Not yet received at the destination warehouse, oldest first'}</p>
            </div>
            {split && tp && (
              <div className="flex flex-wrap gap-1.5 text-xs">
                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-800">To book with carrier <b>{split.no_tracking ?? 0}</b></span>
                <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-indigo-800">Booked with carrier <b>{split.with_carrier ?? 0}</b></span>
              </div>
            )}
            {split && !tp && (
              <div className="flex flex-wrap gap-1.5 text-xs">
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-700">Not bagged <b>{split.not_bagged}</b></span>
                <span className="rounded-full bg-violet-50 px-2.5 py-1 text-violet-800">In bag at origin <b>{split.at_origin}</b></span>
                <span className="rounded-full bg-blue-50 px-2.5 py-1 text-blue-800">On the way <b>{split.on_the_way}</b></span>
              </div>
            )}
          </div>
          {!(stats.pending_list ?? []).length ? (
            <p className="flex items-center justify-center gap-2 p-8 text-sm text-slate-500"><CheckCircle2 size={18} className="text-emerald-600" /> {tp ? 'Nothing pending. Every third-party booking is booked with its carrier.' : 'Nothing pending. Everything has reached its destination warehouse.'}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {stats.pending_list!.map((p) => (
                <li key={p.id}>
                  <Link to={`/shipments/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 sm:px-5">
                    <span className={`grid h-10 w-12 shrink-0 place-items-center rounded-lg text-center text-xs font-semibold leading-tight ${p.days >= 5 ? 'bg-rose-50 text-rose-700' : p.days >= 2 ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>
                      {p.days === 0 ? 'Today' : <>{p.days}<br /><span className="text-[10px] font-medium">day{p.days === 1 ? '' : 's'}</span></>}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2"><span className="font-mono text-sm font-semibold">{p.awb_number}</span><StatusBadge status={p.status} /></span>
                      <span className="block truncate text-xs text-slate-500">{p.sender_city || '—'} → {p.receiver_city} · {p.receiver_name} · {p.pieces} box{p.pieces > 1 ? 'es' : ''}</span>
                    </span>
                    <span className="hidden shrink-0 text-right text-xs sm:block">
                      {p.is_third_party
                        ? <><span className="font-medium text-indigo-700">{p.third_party_carrier || 'Carrier'}</span><span className={`block font-mono ${p.third_party_awb ? 'font-semibold' : 'text-amber-700'}`}>{p.third_party_awb || 'No tracking ID'}</span></>
                        : p.bag_code ? <><span className="font-mono font-semibold text-violet-700">{p.bag_code}</span><span className="block text-slate-500">{p.bag_status}</span></> : <span className="text-slate-400">Not bagged</span>}
                    </span>
                    <ArrowRight size={16} className="shrink-0 text-slate-300" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {(stats.pending ?? 0) > (stats.pending_list ?? []).length && (
            <Link to="/shipments" className="block border-t border-slate-100 px-5 py-3 text-center text-sm font-medium text-brand-600 hover:bg-slate-50">See all {stats.pending} pending →</Link>
          )}
        </div>
      )}

      {(on('chart') || on('status')) && (
        <div className="grid gap-4 lg:grid-cols-3 lg:gap-6">
          {on('chart') && (
            <div className={`card p-4 sm:p-5 ${on('status') ? 'lg:col-span-2' : 'lg:col-span-3'}`}>
              <h2 className="mb-4 text-sm font-semibold text-slate-600">Bookings — last 14 days</h2>
              <div className="flex h-40 items-end gap-1 sm:h-48 sm:gap-1.5">
                {daily.map((d) => (
                  <div key={d.day} className="group relative flex h-full flex-1 flex-col items-center justify-end">
                    <div className="pointer-events-none absolute -top-8 z-10 hidden whitespace-nowrap rounded bg-ink px-2 py-1 text-xs text-white group-hover:block">
                      {d.count} · {fmtDate(d.day)}{money && d.revenue != null ? ` · ${inr(d.revenue)}` : ''}
                    </div>
                    <div className="w-full rounded-t bg-brand-500/80 hover:bg-brand-600" style={{ height: `${(d.count / maxDay) * 100}%`, minHeight: d.count ? 4 : 1 }} />
                    <span className="mt-1 text-[10px] text-slate-400">{new Date(d.day).getDate()}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {on('status') && (
            <div className={`card p-4 sm:p-5 ${on('chart') ? '' : 'lg:col-span-3'}`}>
              <h2 className="mb-4 text-sm font-semibold text-slate-600">By status</h2>
              <div className="space-y-2.5">
                {STATUSES.filter((s) => byStatus[s]).map((s) => (
                  <div key={s}>
                    <div className="mb-1 flex justify-between text-xs"><StatusBadge status={s} /><span className="font-medium">{byStatus[s]}</span></div>
                    <div className="h-1.5 rounded bg-slate-100"><div className="h-1.5 rounded bg-brand-500" style={{ width: `${(byStatus[s] / totalStatus) * 100}%` }} /></div>
                  </div>
                ))}
                {!Object.keys(byStatus).length && <p className="text-sm text-slate-400">No shipments yet.</p>}
              </div>
              <h2 className="mb-2 mt-6 text-sm font-semibold text-slate-600">By mode</h2>
              <div className="flex flex-wrap gap-2">
                {Object.entries(stats.by_mode ?? {}).map(([m, c]) => <span key={m} className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs">{m}: <b>{c}</b></span>)}
              </div>
            </div>
          )}
        </div>
      )}

      {on('recent') && (
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between px-4 py-4 sm:px-5">
            <h2 className="text-sm font-semibold text-slate-600">Recent bookings</h2>
            <Link to="/shipments" className="text-sm text-brand-600">View all →</Link>
          </div>
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {recent.map((s) => (
              <li key={s.id}>
                <Link to={`/shipments/${s.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 sm:px-5">
                  <span className="w-28 shrink-0 font-mono text-sm font-medium text-brand-600">{s.awb_number}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">{s.sender_city} → {s.receiver_city}</span>
                  <span className="hidden text-xs text-slate-500 sm:block">{s.transport_mode}</span>
                  <StatusBadge status={s.status} />
                  <span className="hidden w-24 text-right text-xs text-slate-500 sm:block">{fmtDate(s.booking_date)}</span>
                </Link>
              </li>
            ))}
            {!recent.length && <li className="p-6 text-center text-sm text-slate-400">No bookings yet.</li>}
          </ul>
        </div>
      )}

      {!kpis.length && !on('pending_list') && !on('chart') && !on('status') && !on('recent') && (
        <div className="card p-10 text-center text-sm text-slate-500">Your admin hasn't turned on any dashboard cards for you yet.</div>
      )}
    </div>
  )
}