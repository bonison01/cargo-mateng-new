// /home/claude/cargoflow/src/components/Layout.tsx
import {
  LayoutDashboard, Zap, FilePlus2, FileUp, PackageSearch, Package, Building2, Clock, History, Users, Settings, Navigation,
  PanelLeftClose, PanelLeftOpen, Plane, Wallet, HandCoins, ReceiptText, MapPin, LogOut, Menu, X, ChevronDown, ChevronLeft, ChevronRight, type LucideIcon,
} from 'lucide-react'
import { Suspense, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { dataStart, type Job } from '../lib/types'
import { fmtDate } from '../lib/charges'
import { Spinner } from './ui'
import ErrorBoundary from './ErrorBoundary'
import NotificationBell from './NotificationBell'
import { DEFAULT_LOGO, LOGO_HEIGHT, type LogoPlace } from '../lib/logo'
import { useNetwork } from '../lib/network'
import { useBranding } from '../lib/branding'

type Item = { to: string; label: string; icon: LucideIcon; jobs?: Job[] }
const GROUPS: { title?: string; items: Item[] }[] = [
  { items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard }] },
  {
    title: 'Bookings', items: [
      { to: '/quick-booking', label: 'Quick Booking', icon: Zap, jobs: ['booking', 'quick_booking'] },
      { to: '/shipments/new', label: 'Full Booking', icon: FilePlus2, jobs: ['booking'] },
      { to: '/bulk-upload', label: 'Bulk Upload', icon: FileUp, jobs: ['booking', 'quick_booking'] },
      { to: '/shipments', label: 'Shipments', icon: PackageSearch },
      { to: '/customers', label: 'Customers & Dues', icon: Building2 },
    ],
  },
  {
    title: 'Operations', items: [
      { to: '/bags', label: 'Bags', icon: Package },
      { to: '/dockets', label: 'Dockets', icon: Plane, jobs: ['dockets'] },
      { to: '/attendance', label: 'Attendance', icon: Clock },
    ],
  },
  {
    title: 'Money', items: [
      { to: '/cashflow', label: 'Cash Flow', icon: Wallet, jobs: ['accounts', 'reports', 'cashflow'] },
      { to: '/expense-notes', label: 'Expense Notes', icon: ReceiptText },
      { to: '/payment-notes', label: 'Payment Notes', icon: HandCoins },
    ],
  },
  {
    title: 'Admin', items: [
      { to: '/activity', label: 'Activity Log', icon: History },
      { to: '/users', label: 'Users & Access', icon: Users, jobs: ['admin'] },
      { to: '/settings', label: 'Business Settings', icon: Settings, jobs: ['admin'] },
    ],
  },
]

/** Requires a signed-in, approved user. Optionally requires one of `jobs`. */
export function RequireAuth({ jobs, children }: { jobs?: Job[]; children: JSX.Element }) {
  const { session, profile, loading, hasJob } = useAuth()
  const loc = useLocation()
  if (loading) return <Spinner />
  if (!session) return <Navigate to="/" state={{ from: loc.pathname }} replace />
  if (!profile) return <Spinner label="Loading profile…" />
  if (profile.status !== 'active' || profile.jobs.length === 0) return <Navigate to="/pending" replace />
  if (jobs && !hasJob(...jobs)) {
    return <div className="p-10 text-center text-slate-500">You don't have access to this page. Ask an admin to grant the right job.</div>
  }
  return children
}

export const LOGO_SRC = DEFAULT_LOGO

/**
 * The company logo, never cropped. `tone`: 'dark' = on the green brand colour, 'light' = on white.
 * Uses the logos uploaded in Business Settings; if only the logo for green was uploaded,
 * it is shown on a small green badge on white backgrounds so a white logo stays visible.
 */
export function Logo({ place, tone = 'dark', square = false, className = '' }: { place: LogoPlace; tone?: 'dark' | 'light'; square?: boolean; className?: string }) {
  const b = useBranding()
  const h = Math.round(LOGO_HEIGHT[place] * (b.logo_scale || 100) / 100)
  const src = tone === 'dark' ? (b.logo_dark_url || DEFAULT_LOGO) : (b.logo_light_url || b.logo_dark_url || DEFAULT_LOGO)
  const badge = tone === 'light' && !b.logo_light_url
  const img = <img src={src} alt={b.company_name || 'Mateng'} draggable={false} className="block select-none object-contain"
    style={square ? { height: h, width: h } : { height: h, width: 'auto', maxWidth: h * 6 }} />
  return badge
    ? <span className={`inline-flex shrink-0 self-start rounded-lg bg-brand-600 px-2 py-1 ${className}`}>{img}</span>
    : <span className={`inline-flex shrink-0 self-start ${className}`}>{img}</span>
}

const initials = (s: string) => s.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('')

export default function Layout() {
  const { profile, hasJob, signOut, myLocations, currentLocation, setCurrentLocationId } = useAuth()
  const loc = useLocation()
  const { tp } = useNetwork()
  const [open, setOpen] = useState(false)
  // Desktop sidebar: full width, or icons only (remembered). Ctrl/⌘ + B toggles.
  const [mini, setMini] = useState(() => { try { return localStorage.getItem('cf_nav_mini') === '1' } catch { return false } })
  useEffect(() => { try { localStorage.setItem('cf_nav_mini', mini ? '1' : '0') } catch { /* ignore */ } }, [mini])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); setMini((h) => !h) } }
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [])
  useEffect(() => { setOpen(false) }, [loc.pathname])

  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter((n) => !n.jobs || hasJob(...n.jobs)) })).filter((g) => g.items.length)
  const m = mini && !open
  const name = profile?.full_name || profile?.email || ''

  // Phone bottom bar: the four most used places + "More".
  const tabs: Item[] = [
    { to: '/', label: 'Home', icon: LayoutDashboard },
    ...(hasJob('booking', 'quick_booking') ? [{ to: '/quick-booking', label: 'Book', icon: Zap }] : []),
    { to: '/shipments', label: 'Shipments', icon: PackageSearch },
    { to: '/bags', label: 'Bags', icon: Package },
  ]

  return (
    <div className="flex min-h-screen">
      {/* ── sidebar (desktop) / drawer (phone) ── */}
      <aside className={`no-print fixed inset-y-0 left-0 z-50 flex flex-col bg-brand-600 text-white transition-all duration-200
        lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${open ? 'translate-x-0 shadow-2xl' : '-translate-x-full'} ${m ? 'w-72 lg:w-[76px]' : 'w-72 lg:w-64'}`}>
        <div className={`flex h-16 shrink-0 items-center ${m ? 'justify-center' : 'justify-between px-6'}`}>
          <Link to="/" title="Mateng">
            {m ? <Logo place="sidebarCollapsed" square /> : <Logo place="sidebar" />}
          </Link>
          <button className="grid h-9 w-9 place-items-center rounded-lg text-white/80 hover:bg-white/10 lg:hidden" onClick={() => setOpen(false)}><X size={20} /></button>
        </div>

        <nav className={`flex-1 overflow-y-auto pb-4 [scrollbar-color:rgba(255,255,255,.2)_transparent] ${m ? 'px-3' : 'px-4'}`}>
          {groups.map((g, gi) => (
            <div key={gi} className={gi ? 'mt-5' : 'mt-1'}>
              {g.title && (m
                ? <div className="mx-auto mb-2 h-px w-6 bg-white/15" />
                : <div className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-white/45">{g.title}</div>)}
              <div className="space-y-0.5">
                {g.items.map((n) => (
                  <NavLink key={n.to} to={n.to} end={n.to === '/' || n.to === '/shipments'} title={m ? n.label : undefined}
                    className={({ isActive }) => `group flex items-center rounded-xl text-[14.5px] font-medium transition
                      ${m ? 'h-11 justify-center' : 'h-10 gap-3 px-3'}
                      ${isActive ? 'bg-white text-brand-700 shadow-sm' : 'text-white/80 hover:bg-white/10 hover:text-white'}`}>
                    <n.icon size={m ? 22 : 20} strokeWidth={1.9} className="shrink-0" />{!m && n.label}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
          <a href="/track" target="_blank" rel="noreferrer" title={m ? 'Public tracking' : undefined}
            className={`mt-5 flex items-center rounded-xl text-sm text-white/70 hover:bg-white/10 hover:text-white ${m ? 'h-11 justify-center' : 'h-10 gap-3 px-3'}`}>
            <Navigation size={18} className="shrink-0" />{!m && 'Public tracking ↗'}
          </a>
        </nav>

        {/* desktop: click anywhere on the right edge to expand / collapse */}
        <button onClick={() => setMini(!mini)} title={mini ? 'Expand menu (Ctrl+B)' : 'Collapse menu (Ctrl+B)'} aria-label="Toggle menu"
          className="group absolute inset-y-0 -right-2 z-10 hidden w-4 cursor-pointer lg:block">
          <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-transparent transition group-hover:bg-brand-400" />
          <span className="absolute left-1/2 top-[76px] grid h-6 w-6 -translate-x-1/2 place-items-center rounded-full border border-slate-200 bg-white text-slate-500 opacity-0 shadow-md transition group-hover:opacity-100 group-hover:text-brand-600">
            {mini ? <ChevronRight size={14} strokeWidth={2.5} /> : <ChevronLeft size={14} strokeWidth={2.5} />}
          </span>
        </button>
        <button className="hidden h-12 shrink-0 items-center justify-center gap-2 border-t border-white/10 text-sm text-white/60 hover:bg-white/5 hover:text-white lg:flex"
          onClick={() => setMini(!mini)} title="Collapse / expand menu (Ctrl+B)">
          {mini ? <PanelLeftOpen size={20} /> : <><PanelLeftClose size={18} /> Collapse</>}
        </button>
      </aside>
      {open && <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px] lg:hidden" onClick={() => setOpen(false)} />}

      {/* ── main column ── */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className={`no-print sticky top-0 z-30 flex h-14 items-center gap-3 border-b px-4 backdrop-blur lg:h-16 lg:px-8 ${tp ? 'border-indigo-200 bg-indigo-50/95' : 'border-slate-200/80 bg-white/90'}`}>
          {/* phone: logo; desktop: collapse */}
          <Link to="/" className="flex items-center lg:hidden"><Logo place="phoneHeader" tone="light" /></Link>
          <button className="hidden h-9 w-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 lg:grid" onClick={() => setMini(!mini)} title="Menu (Ctrl+B)"><Menu size={20} /></button>

          <div className="flex min-w-0 flex-1 items-center justify-end gap-2 lg:justify-start">
            {myLocations.length > 1 ? (
              <label className="flex min-w-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white py-0 pl-2.5 text-sm hover:border-slate-300">
                <MapPin size={15} className="shrink-0 text-brand-600" />
                <select className="min-w-0 max-w-[150px] cursor-pointer truncate bg-transparent py-1.5 pr-1 outline-none sm:max-w-none" value={currentLocation?.id ?? ''}
                  onChange={(e) => setCurrentLocationId(e.target.value)} title="Working location">
                  {myLocations.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.pincode})</option>)}
                </select>
              </label>
            ) : currentLocation ? (
              <span className="flex min-w-0 items-center gap-1.5 truncate text-sm text-slate-600"><MapPin size={15} className="shrink-0 text-brand-600" />{currentLocation.name} · {currentLocation.pincode}</span>
            ) : <span className="text-sm text-amber-600">No location assigned</span>}
            {dataStart(profile) && (
              <span className="hidden rounded-full bg-amber-50 px-3 py-1 text-xs text-amber-800 ring-1 ring-amber-200 xl:inline" title="Your admin has limited how far back you can see records">
                Data from {fmtDate(dataStart(profile))}
              </span>
            )}
          </div>

          <NetworkSwitch />
          <NotificationBell />
          <UserMenu name={name} jobs={profile?.jobs ?? []} onSignOut={signOut} />
        </header>
        {tp && <div className="no-print h-1 bg-gradient-to-r from-indigo-500 via-indigo-400 to-indigo-500" />}

        <main className="flex-1 px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-10 lg:pt-8"><ErrorBoundary resetKey={loc.pathname}><Suspense fallback={<Spinner />}><Outlet /></Suspense></ErrorBoundary></main>

        {/* ── phone bottom bar ── */}
        <nav className="no-print fixed inset-x-0 bottom-0 z-30 grid border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
          style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}>
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.to === '/' || t.to === '/shipments'}
              className={({ isActive }) => `flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium ${isActive ? 'text-brand-600' : 'text-slate-500'}`}>
              {({ isActive }) => (<>
                <span className={`grid h-7 w-12 place-items-center rounded-full transition ${isActive ? 'bg-brand-50' : ''}`}><t.icon size={21} strokeWidth={isActive ? 2.2 : 1.8} /></span>
                {t.label}
              </>)}
            </NavLink>
          ))}
          <button onClick={() => setOpen(true)} className="flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium text-slate-500">
            <span className="grid h-7 w-12 place-items-center rounded-full"><Menu size={21} strokeWidth={1.8} /></span>More
          </button>
        </nav>
      </div>
    </div>
  )
}

/** Own network ⇄ third-party bookings (India Post etc.). Every page that shows bookings, invoices or cash follows it. */
function NetworkSwitch() {
  const { network, setNetwork } = useNetwork()
  const opt = (k: 'own' | 'tp', short: string, long: string, cls: string) => (
    <button onClick={() => setNetwork(k)} title={k === 'tp' ? 'Bookings sent through India Post and other carriers' : 'Bookings on our own network'}
      className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 sm:text-sm ${network === k ? cls : 'text-slate-500 hover:text-ink'}`}>
      <span className="sm:hidden">{short}</span><span className="hidden sm:inline">{long}</span>
    </button>
  )
  return (
    <>
      {/* phones: one tap flips the side */}
      <button onClick={() => setNetwork(network === 'tp' ? 'own' : 'tp')} title="Switch between own network and third-party bookings"
        className={`shrink-0 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-xs font-bold sm:hidden ${network === 'tp' ? 'bg-indigo-600 text-white' : 'bg-white text-brand-700 ring-1 ring-slate-200'}`}>
        {network === 'tp' ? '3rd party ⇄' : 'Own ⇄'}
      </button>
      <div className="hidden shrink-0 items-center rounded-xl bg-white p-0.5 ring-1 ring-slate-200 sm:flex" role="group" aria-label="Booking side">
        {opt('own', 'Own', 'Mateng', 'bg-brand-600 text-white shadow-sm')}
        {opt('tp', '3rd party', 'Third party', 'bg-indigo-600 text-white shadow-sm')}
      </div>
    </>
  )
}

function UserMenu({ name, jobs, onSignOut }: { name: string; jobs: string[]; onSignOut: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const c = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', c)
    return () => document.removeEventListener('mousedown', c)
  }, [])
  return (
    <div ref={ref} className="relative shrink-0">
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2.5 rounded-xl p-1 pr-1 hover:bg-slate-100 sm:pr-2">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-600 text-sm font-semibold text-white">{initials(name) || '?'}</span>
        <span className="hidden text-left sm:block">
          <span className="block max-w-[160px] truncate text-sm font-medium leading-tight">{name}</span>
          <span className="block max-w-[160px] truncate text-xs capitalize leading-tight text-slate-500">{jobs.join(' · ').replace(/_/g, ' ')}</span>
        </span>
        <ChevronDown size={16} className="hidden text-slate-400 sm:block" />
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-2xl border border-slate-200 bg-white text-sm shadow-xl">
          <div className="border-b border-slate-100 px-4 py-3">
            <div className="truncate font-medium">{name}</div>
            <div className="mt-1 flex flex-wrap gap-1">{jobs.map((j) => <span key={j} className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] capitalize text-brand-700">{j.replace(/_/g, ' ')}</span>)}</div>
          </div>
          <Link to="/attendance" onClick={() => setOpen(false)} className="flex items-center gap-2.5 px-4 py-2.5 text-slate-700 hover:bg-slate-50"><Clock size={16} /> Attendance</Link>
          <button onClick={onSignOut} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-red-600 hover:bg-red-50"><LogOut size={16} /> Sign out</button>
        </div>
      )}
    </div>
  )
}