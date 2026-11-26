// /home/claude/cargoflow/src/pages/Users.tsx
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate } from '../lib/charges'
import { DATA_WINDOWS, JOBS, dataStart, type DataWindow, type Job, type Location, type Profile } from '../lib/types'
import { Spinner } from '../components/ui'
import { cleanPhone, phoneAttrs } from '../lib/phone'
import { Drawer } from '../components/settings-ui'
import { DASHBOARD_CARDS, defaultCards } from '../lib/dashboardCards'
import { Check, History, MapPin, Pencil, Phone, Search, ShieldCheck, UserPlus } from 'lucide-react'

const PILL: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-800', active: 'bg-emerald-100 text-emerald-700', disabled: 'bg-slate-200 text-slate-600',
}

function AccessModal({ u, self, locations, onClose, onSaved }: {
  u: Profile; self: boolean; locations: Location[]; onClose: () => void; onSaved: () => void
}) {
  const [fullName, setFullName] = useState(u.full_name ?? '')
  const [phone, setPhone] = useState(u.phone ?? '')
  const [status, setStatus] = useState(u.status)
  const [jobs, setJobs] = useState<Job[]>(u.jobs)
  const [allLocs, setAllLocs] = useState(!!u.all_locations)
  // null = default cards for their jobs
  const [cards, setCards] = useState<string[] | null>(u.dashboard_cards ?? null)
  const shownCards = cards ?? defaultCards(jobs)
  const toggleCard = (k: string) => setCards(shownCards.includes(k) ? shownCards.filter((x) => x !== k) : [...shownCards, k])
  const [locs, setLocs] = useState<string[]>(u.location_ids ?? [])
  const [win, setWin] = useState<DataWindow>(u.data_window ?? 'full')
  const [winFrom, setWinFrom] = useState(u.data_from ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const isAdmin = jobs.includes('admin')

  const toggleJob = (j: Job) => {
    if (self && j === 'admin') return // can't remove your own admin access
    setJobs(jobs.includes(j) ? jobs.filter((x) => x !== j) : [...jobs, j])
  }
  const toggleLoc = (id: string) => setLocs(locs.includes(id) ? locs.filter((x) => x !== id) : [...locs, id])
  const makeDefault = (id: string) => setLocs([id, ...locs.filter((x) => x !== id)])

  async function save() {
    if (status === 'active' && jobs.length === 0) return setError('Give at least one job before activating.')
    if (status === 'active' && !allLocs && locs.length === 0) return setError('Give at least one location (or All locations).')
    if (win === 'custom' && !winFrom) return setError('Pick the start date for data history.')
    setBusy(true); setError('')
    const { error } = await supabase.from('profiles').update({
      full_name: fullName || null, phone: phone || null, status: self ? u.status : status, jobs,
      all_locations: allLocs, location_ids: locs, dashboard_cards: cards, data_window: win, data_from: win === 'custom' ? winFrom : null, branch: locations.find((l) => l.id === locs[0])?.name ?? null,
    }).eq('id', u.id)
    setBusy(false)
    if (error) return setError(error.message)
    onSaved()
  }

  const sec = 'text-xs font-semibold uppercase tracking-wide text-slate-500'
  return (
    <Drawer width="max-w-2xl" title={u.status === 'pending' ? 'Review & approve' : 'Edit access'} subtitle={u.email ?? undefined} onClose={onClose}
      footer={<>
        {error && <span className="mr-auto text-sm text-red-600">{error}</span>}
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : u.status === 'pending' && status === 'active' ? 'Approve & save' : 'Save access'}</button>
      </>}>
      {/* person */}
      <div className="flex items-center gap-3">
        <Avatar name={fullName || u.email || ""} size="lg" />
        <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
          <label className="block"><span className="label">Name</span><input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>
          <label className="block"><span className="label">Phone</span><input className="input" {...phoneAttrs} value={cleanPhone(phone)} onChange={(e) => setPhone(cleanPhone(e.target.value))} /></label>
        </div>
      </div>

      <div>
        <div className={`${sec} mb-2`}>Account</div>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
          {(['pending', 'active', 'disabled'] as const).map((st) => (
            <button key={st} type="button" disabled={self} onClick={() => setStatus(st)}
              className={`rounded-lg py-2 text-sm font-medium capitalize transition disabled:cursor-not-allowed ${status === st ? (st === 'active' ? 'bg-emerald-600 text-white shadow-sm' : st === 'disabled' ? 'bg-slate-700 text-white shadow-sm' : 'bg-amber-500 text-white shadow-sm') : 'text-slate-500'}`}>{st}</button>
          ))}
        </div>
        {self && <p className="mt-1 text-xs text-slate-400">You can't change your own account status.</p>}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between"><span className={sec}>Permissions</span><span className="text-xs text-slate-400">{jobs.length} selected</span></div>
        <div className="grid gap-2 sm:grid-cols-2">
          {JOBS.map((j) => {
            const on = jobs.includes(j.key)
            return (
              <button type="button" key={j.key} onClick={() => toggleJob(j.key)} disabled={self && j.key === 'admin'}
                className={`flex items-start gap-3 rounded-xl border p-3 text-left text-sm transition ${on ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-slate-300'} disabled:opacity-60`}>
                <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300'}`}>{on && <Check size={13} strokeWidth={3} />}</span>
                <span><b className="font-semibold">{j.label}</b><span className="block text-xs text-slate-500">{j.desc}</span></span>
              </button>
            )
          })}
        </div>
        <p className="mt-2 text-xs text-slate-400">Everyone approved can see Dashboard, Shipments, Customers and their own Attendance.</p>
      </div>

      <div>
        <div className={`${sec} mb-2`}>Locations</div>
        <label className="mb-2 flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-sm">
          <input type="checkbox" checked={allLocs} onChange={(e) => setAllLocs(e.target.checked)} />
          <b>All locations</b> <span className="text-xs text-slate-400">— sees every branch, including new ones</span>
        </label>
        {self && !allLocs && <p className="mb-2 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">You're limiting your own access. After saving you'll only see bookings, bags and money for the locations ticked below.</p>}
        {!allLocs && (
          <div className="grid gap-2 sm:grid-cols-2">
            {locations.map((l) => {
              const on = locs.includes(l.id)
              return (
                <div key={l.id} className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-sm ${on ? 'border-brand-500 bg-brand-50' : 'border-slate-200'}`}>
                  <label className="flex min-w-0 cursor-pointer items-center gap-2">
                    <input type="checkbox" checked={on} onChange={() => toggleLoc(l.id)} />
                    <span className="min-w-0"><b className="block truncate">{l.name}</b><span className="text-xs text-slate-500">{l.code} · {l.pincode}</span></span>
                  </label>
                  {on && (locs[0] === l.id
                    ? <span className="shrink-0 rounded-full bg-brand-600 px-2 py-0.5 text-[11px] font-medium text-white">Default</span>
                    : <button type="button" className="shrink-0 text-xs text-slate-500 hover:text-brand-600" onClick={() => makeDefault(l.id)}>Make default</button>)}
                </div>
              )
            })}
            {!locations.length && <p className="text-sm text-slate-400">No locations yet. Add them in Business Settings.</p>}
          </div>
        )}
        <p className="mt-2 text-xs text-slate-400">The default location's PIN is the sender PIN for this user's quick bookings.</p>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className={sec}>Dashboard</span>
          {!isAdmin && (cards
            ? <button type="button" className="text-xs text-brand-600 hover:underline" onClick={() => setCards(null)}>Reset to default for their jobs</button>
            : <span className="text-xs text-slate-400">Default for their jobs</span>)}
        </div>
        {isAdmin ? <p className="text-sm text-slate-500">Admins always see every dashboard card.</p> : (
          <div className="space-y-3">
            {(['Shipments', 'Money', 'Lists & charts'] as const).map((g) => (
              <div key={g}>
                <div className="mb-1.5 text-[11px] font-medium text-slate-400">{g}{g === 'Money' && ' — revenue and dues figures'}</div>
                <div className="flex flex-wrap gap-1.5">
                  {DASHBOARD_CARDS.filter((c) => c.group === g).map((c) => {
                    const on = shownCards.includes(c.key)
                    return (
                      <button type="button" key={c.key} title={c.desc} onClick={() => toggleCard(c.key)}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ring-1 transition ${on ? (g === 'Money' ? 'bg-amber-50 text-amber-800 ring-amber-300' : 'bg-brand-50 text-brand-700 ring-brand-300') : 'bg-white text-slate-400 ring-slate-200 line-through decoration-slate-300'}`}>
                        {on && <Check size={12} strokeWidth={3} />}{c.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
            <p className="text-xs text-slate-400">Turned-off cards are hidden and their figures are not sent to this user's browser.</p>
          </div>
        )}
      </div>

      <div>
        <div className={`${sec} mb-2`}>Data history</div>
        {isAdmin ? <p className="text-sm text-slate-500">Admins always see the full history.</p> : (
          <>
            <div className="grid gap-2 sm:grid-cols-3">
              {DATA_WINDOWS.map((w) => (
                <button type="button" key={w.key} onClick={() => setWin(w.key)}
                  className={`rounded-xl border p-3 text-left text-sm transition ${win === w.key ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-slate-300'}`}>
                  <b className="font-semibold">{w.label}</b><span className="block text-xs text-slate-500">{w.desc}</span>
                </button>
              ))}
            </div>
            {win === 'custom' && <input className="input mt-2 sm:w-48" type="date" value={winFrom} onChange={(e) => setWinFrom(e.target.value)} />}
            <p className="mt-2 text-xs text-slate-400">
              Applies to every list and report.
              {win !== 'full' && ` This user will see records from ${dataStart({ jobs, data_window: win, data_from: winFrom || null }) ?? '…'} onwards.`}
            </p>
          </>
        )}
      </div>
    </Drawer>
  )
}

function Avatar({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  const init = name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?'
  // a stable soft colour per person
  const hues = ['bg-brand-100 text-brand-800', 'bg-sky-100 text-sky-800', 'bg-violet-100 text-violet-800', 'bg-amber-100 text-amber-800', 'bg-rose-100 text-rose-800', 'bg-teal-100 text-teal-800']
  const tone = hues[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % hues.length]
  return <span className={`grid shrink-0 place-items-center rounded-full font-semibold ${tone} ${size === 'lg' ? 'h-14 w-14 text-lg' : 'h-10 w-10 text-sm'}`}>{init}</span>
}

export default function Users() {
  const { profile, refreshProfile } = useAuth()
  const [users, setUsers] = useState<Profile[] | null>(null)
  const [locations, setLocations] = useState<Location[]>([])
  const [filter, setFilter] = useState<'all' | 'pending' | 'active' | 'disabled'>('all')
  const [editing, setEditing] = useState<Profile | null>(null)
  const [q, setQ] = useState('')

  const load = () => supabase.from('profiles').select('*').order('created_at', { ascending: false }).then(({ data }) => setUsers((data as Profile[]) ?? []))
  useEffect(() => {
    load()
    supabase.from('locations').select('*').eq('is_active', true).order('name').then(({ data }) => setLocations((data as Location[]) ?? []))
  }, [])

  async function quickStatus(u: Profile, status: Profile['status']) {
    const { error } = await supabase.from('profiles').update({ status }).eq('id', u.id)
    if (error) alert(error.message); else load()
  }

  if (!users) return <Spinner />
  const count = (f: typeof filter) => (f === 'all' ? users.length : users.filter((u) => u.status === f).length)
  const term = q.trim().toLowerCase()
  const shown = users.filter((u) => (filter === 'all' || u.status === filter) &&
    (!term || `${u.full_name ?? ''} ${u.email} ${u.phone ?? ''}`.toLowerCase().includes(term)))
  const waiting = users.filter((u) => u.status === 'pending')
  const locName = (id: string) => locations.find((l) => l.id === id)?.name ?? '?'
  const jobLabel = (j: string) => JOBS.find((x) => x.key === j)?.label ?? j

  return (
    <div className="mx-auto max-w-[1200px] space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1>Users & access</h1>
          <p className="truncate text-sm text-slate-500">Approve sign-ups and choose what each person can see and do.</p>
        </div>
      </div>

      {/* stats */}
      <div className="grid grid-cols-3 gap-3">
        {([['active', 'Active', 'text-emerald-700'], ['pending', 'Waiting', 'text-amber-600'], ['disabled', 'Disabled', 'text-slate-500']] as const).map(([k, l, tone]) => (
          <button key={k} onClick={() => setFilter(k)} className={`card p-4 text-left transition hover:ring-2 hover:ring-brand-100 ${filter === k ? 'ring-2 ring-brand-500' : ''}`}>
            <div className="text-xs font-medium text-slate-500">{l}</div>
            <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{count(k)}</div>
          </button>
        ))}
      </div>

      {/* waiting for approval */}
      {waiting.length > 0 && filter !== 'disabled' && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-amber-900"><UserPlus size={17} /> {waiting.length} waiting for approval</div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {waiting.map((u) => (
              <div key={u.id} className="flex items-center gap-3 rounded-xl bg-white p-3 shadow-sm ring-1 ring-amber-100">
                <Avatar name={u.full_name || u.email || ""} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{u.full_name || u.email}</div>
                  <div className="truncate text-xs text-slate-500">{u.phone || u.email} · {fmtDate(u.created_at)}</div>
                </div>
                <button className="btn-primary btn-sm shrink-0" onClick={() => setEditing(u)}>Review</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
          {(['all', 'active', 'pending', 'disabled'] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium capitalize ring-1 transition ${filter === f ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300'}`}>
              {f === 'pending' ? 'Waiting' : f}<span className={`text-xs ${filter === f ? 'text-white/70' : 'text-slate-400'}`}>{count(f)}</span>
            </button>
          ))}
        </div>
        <div className="relative sm:ml-auto sm:w-72">
          <Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search name, email, phone…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {/* people */}
      <div className="card divide-y divide-slate-100 overflow-hidden">
        {shown.map((u) => {
          const self = u.id === profile?.id
          const admin = u.jobs.includes('admin')
          const limited = !admin && u.data_window && u.data_window !== 'full'
          return (
            <div key={u.id} className="flex flex-col gap-3 p-4 sm:px-5 lg:flex-row lg:items-center lg:gap-5">
              {/* who */}
              <div className="flex min-w-0 items-center gap-3 lg:w-72 lg:shrink-0">
                <Avatar name={u.full_name || u.email || ""} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium">{u.full_name || '—'}</span>
                    {self && <span className="shrink-0 rounded-full bg-slate-100 px-1.5 text-[10px] font-medium text-slate-500">You</span>}
                  </div>
                  <div className="truncate text-xs text-slate-500">{u.email}</div>
                  {u.phone && <div className="flex items-center gap-1 text-xs text-slate-400"><Phone size={11} /> {u.phone}</div>}
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium capitalize lg:hidden ${PILL[u.status]}`}>{u.status === 'pending' ? 'waiting' : u.status}</span>
              </div>

              {/* what they can do */}
              <div className="min-w-0 flex-1 space-y-2 pl-[52px] lg:pl-0">
                <div className="flex flex-wrap gap-1">
                  {admin
                    ? <span className="inline-flex items-center gap-1 rounded-full bg-brand-600 px-2.5 py-0.5 text-xs font-medium text-white"><ShieldCheck size={12} /> Administrator</span>
                    : u.jobs.map((j) => <span key={j} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-700">{jobLabel(j)}</span>)}
                  {!u.jobs.length && <span className="text-xs text-slate-400">No permissions yet</span>}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1"><MapPin size={12} className="text-slate-400" />
                    {u.all_locations ? 'All locations'
                      : (u.location_ids ?? []).length ? (u.location_ids ?? []).map((id, i) => <span key={id} className={i === 0 ? 'font-medium text-ink' : ''}>{locName(id)}{i < (u.location_ids ?? []).length - 1 ? ',' : ''}</span>)
                        : <span className="text-amber-700">No location</span>}
                  </span>
                  <span className="inline-flex items-center gap-1"><History size={12} className="text-slate-400" />
                    {limited ? <span className="text-amber-700">{DATA_WINDOWS.find((w) => w.key === u.data_window)?.label}{u.data_window === 'custom' && u.data_from ? ` ${u.data_from}` : ''}</span> : 'Full history'}
                  </span>
                  <span>Joined {fmtDate(u.created_at)}</span>
                </div>
              </div>

              {/* status + actions */}
              <div className="flex items-center gap-2 pl-[52px] lg:pl-0">
                <span className={`hidden rounded-full px-2.5 py-0.5 text-xs font-medium capitalize lg:inline ${PILL[u.status]}`}>{u.status === 'pending' ? 'waiting' : u.status}</span>
                <button className={u.status === 'pending' ? 'btn-primary btn-sm' : 'btn-ghost btn-sm'} onClick={() => setEditing(u)}>
                  {u.status === 'pending' ? 'Review & approve' : <><Pencil size={13} /> Edit access</>}
                </button>
                {!self && u.status === 'active' && <button className="btn-ghost btn-sm text-red-600" onClick={() => quickStatus(u, 'disabled')}>Disable</button>}
                {!self && u.status === 'disabled' && <button className="btn-ghost btn-sm" onClick={() => quickStatus(u, 'active')}>Enable</button>}
              </div>
            </div>
          )
        })}
        {!shown.length && <div className="p-12 text-center text-sm text-slate-400">No users here.</div>}
      </div>

      {editing && (
        <AccessModal u={editing.status === 'pending' ? { ...editing, status: 'active' as const } : editing}
          self={editing.id === profile?.id} locations={locations}
          onClose={() => setEditing(null)}
          onSaved={() => { if (editing.id === profile?.id) refreshProfile(); setEditing(null); load() }} />
      )}
    </div>
  )
}