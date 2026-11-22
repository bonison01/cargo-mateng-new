// /home/claude/cargoflow/src/components/Layout.tsx
import { Ic } from './icons'
import {
  LayoutDashboard, Zap, FilePlus2, PackageSearch, Package, Building2, Clock, History, Users, Settings, Navigation,
  PanelLeftClose, PanelLeftOpen, Plane, Wallet, HandCoins, type LucideIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { dataStart, type Job } from '../lib/types'
import { fmtDate } from '../lib/charges'
import { Spinner } from './ui'

const NAV: { to: string; label: string; icon: LucideIcon; jobs?: Job[] }[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/quick-booking', label: 'Quick Booking', icon: Zap, jobs: ['booking', 'quick_booking'] },
  { to: '/shipments/new', label: 'Full Booking', icon: FilePlus2, jobs: ['booking'] },
  { to: '/shipments', label: 'Shipments', icon: PackageSearch },
  { to: '/bags', label: 'Bags', icon: Package },
  { to: '/dockets', label: 'Dockets', icon: Plane, jobs: ['dockets'] },
  { to: '/customers', label: 'Customers & Dues', icon: Building2 },
  { to: '/cashflow', label: 'Cash Flow', icon: Wallet, jobs: ['accounts', 'reports', 'cashflow'] },
  { to: '/payment-notes', label: 'Payment Notes', icon: HandCoins },
  { to: '/attendance', label: 'Attendance', icon: Clock },
  { to: '/activity', label: 'Activity Log', icon: History },
  { to: '/users', label: 'Users & Access', icon: Users, jobs: ['admin'] },
  { to: '/settings', label: 'Business Settings', icon: Settings, jobs: ['admin'] },
]

/** Requires a signed-in, approved user. Optionally requires one of `jobs`. */
export function RequireAuth({ jobs, children }: { jobs?: Job[]; children: JSX.Element }) {
  const { session, profile, loading, hasJob } = useAuth()
  const loc = useLocation()
  if (loading) return <Spinner />
  if (!session) return <Navigate to="/login" state={{ from: loc.pathname }} replace />
  if (!profile) return <Spinner label="Loading profile…" />
  if (profile.status !== 'active' || profile.jobs.length === 0) return <Navigate to="/pending" replace />
  if (jobs && !hasJob(...jobs)) {
    return <div className="p-10 text-center text-slate-500">You don't have access to this page. Ask an admin to grant the right job.</div>
  }
  return children
}

export default function Layout() {
  const { profile, hasJob, signOut, myLocations, currentLocation, setCurrentLocationId } = useAuth()
  const [open, setOpen] = useState(false)
  // Sidebar: full width, or collapsed to icons only (remembered). Ctrl/⌘ + B toggles.
  const [mini, setMini] = useState(() => { try { return localStorage.getItem('cf_nav_mini') === '1' } catch { return false } })
  useEffect(() => { try { localStorage.setItem('cf_nav_mini', mini ? '1' : '0') } catch { /* ignore */ } }, [mini])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); setMini((h) => !h) } }
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [])
  const items = NAV.filter((n) => !n.jobs || hasJob(...n.jobs))
  const m = mini && !open // the mobile drawer always shows labels

  return (
    <div className="flex min-h-screen">
      <aside className={`no-print fixed inset-y-0 left-0 z-40 flex transform flex-col bg-ink text-slate-300 transition-all md:sticky md:top-0 md:h-screen md:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'} ${m ? 'w-60 md:w-16' : 'w-60'}`}>
        <div className={`flex h-16 items-center text-lg font-bold text-white ${m ? 'justify-center px-0' : 'px-5'}`}>
          <span className="flex items-center gap-2"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-500"><Ic.Plane /> </span>{!m && 'CargoFlow'}</span>
        </div>
        <nav className={`flex-1 space-y-1 overflow-y-auto ${m ? 'px-2' : 'px-3'}`}>
          {items.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/' || n.to === '/shipments'} onClick={() => setOpen(false)} title={m ? n.label : undefined}
              className={({ isActive }) => `flex items-center rounded-lg text-[15px] ${m ? 'justify-center py-3' : 'gap-3 px-3 py-2.5'} ${isActive ? 'bg-brand-600 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}>
              <n.icon size={m ? 24 : 22} strokeWidth={1.8} className="shrink-0" />{!m && n.label}
            </NavLink>
          ))}
          <a href="/track" target="_blank" title={m ? 'Public tracking' : undefined}
            className={`flex items-center rounded-lg py-2 text-sm hover:bg-white/5 ${m ? 'justify-center' : 'gap-3 px-3'}`}>
            <span className={`text-center ${m ? 'text-lg' : 'w-5'}`}><Ic.Track /> </span>{!m && 'Public Tracking ↗'}
          </a>
        </nav>
        <button className="hidden border-t border-white/10 py-3 text-sm text-slate-400 hover:bg-white/5 hover:text-white md:block"
          onClick={() => setMini(!mini)} title="Collapse / expand menu (Ctrl+B)">
          <span className="flex items-center justify-center gap-2">{mini ? <PanelLeftOpen size={22} /> : <><PanelLeftClose size={20} /> Collapse menu</>}</span>
        </button>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/30 md:hidden" onClick={() => setOpen(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 md:px-8">
          <button className="btn-ghost btn-sm" onClick={() => (window.innerWidth < 768 ? setOpen(true) : setMini(!mini))} title="Menu (Ctrl+B)"><Ic.Menu /> </button>
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <span className="hidden md:inline"><Ic.Pin /> </span>
            {myLocations.length > 1 ? (
              <select className="input w-auto py-1" value={currentLocation?.id ?? ''} onChange={(e) => setCurrentLocationId(e.target.value)} title="Working location">
                {myLocations.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.pincode})</option>)}
              </select>
            ) : currentLocation ? <span>{currentLocation.name} · {currentLocation.pincode}</span>
              : <span className="text-amber-600">No location assigned</span>}
          </div>
          <div className="flex items-center gap-3">
            {dataStart(profile) && (
              <span className="hidden rounded-full bg-amber-50 px-3 py-1 text-xs text-amber-800 ring-1 ring-amber-200 lg:inline" title="Your admin has limited how far back you can see records">
                Data from {fmtDate(dataStart(profile))}
              </span>
            )}
            <div className="text-right">
              <div className="text-sm font-medium">{profile?.full_name || profile?.email}</div>
              <div className="text-xs capitalize text-slate-500">{profile?.jobs.join(' · ')}</div>
            </div>
            <button className="btn-ghost btn-sm" onClick={signOut}>Sign out</button>
          </div>
        </header>
        <main className="flex-1 p-4 md:p-8"><Outlet /></main>
      </div>
    </div>
  )
}