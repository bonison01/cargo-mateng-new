// /home/claude/cargoflow/src/pages/Users.tsx
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtDate } from '../lib/charges'
import { DATA_WINDOWS, JOBS, dataStart, type DataWindow, type Job, type Location, type Profile } from '../lib/types'
import { Spinner } from '../components/ui'
import { cleanPhone, phoneAttrs } from '../lib/phone'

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
    if (status === 'active' && !isAdmin && !allLocs && locs.length === 0) return setError('Give at least one location (or All locations).')
    if (win === 'custom' && !winFrom) return setError('Pick the start date for data history.')
    setBusy(true); setError('')
    const { error } = await supabase.from('profiles').update({
      full_name: fullName || null, phone: phone || null, status: self ? u.status : status, jobs,
      all_locations: allLocs, location_ids: locs, data_window: win, data_from: win === 'custom' ? winFrom : null, branch: locations.find((l) => l.id === locs[0])?.name ?? null,
    }).eq('id', u.id)
    setBusy(false)
    if (error) return setError(error.message)
    onSaved()
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-center overflow-y-auto bg-slate-900/40 p-4" onClick={onClose}>
      <div className="card my-auto h-fit w-full max-w-2xl space-y-5 p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div><h3 className="text-lg font-semibold">Edit access</h3><p className="text-sm text-slate-500">{u.email}</p></div>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${PILL[u.status]}`}>{u.status}</span>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block"><span className="label">Name</span><input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>
          <label className="block"><span className="label">Phone</span><input className="input" {...phoneAttrs} value={cleanPhone(phone)} onChange={(e) => setPhone(cleanPhone(e.target.value))} /></label>
          <label className="block"><span className="label">Status</span>
            <select className="input" disabled={self} value={status} onChange={(e) => setStatus(e.target.value as Profile['status'])}>
              <option value="pending">Pending</option><option value="active">Active</option><option value="disabled">Disabled</option>
            </select></label>
        </div>

        <div>
          <div className="label">Permissions (pages & jobs)</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {JOBS.map((j) => (
              <label key={j.key} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm ${jobs.includes(j.key) ? 'border-brand-500 bg-brand-50' : 'border-slate-200'} ${self && j.key === 'admin' ? 'opacity-60' : ''}`}>
                <input type="checkbox" className="mt-0.5" checked={jobs.includes(j.key)} disabled={self && j.key === 'admin'} onChange={() => toggleJob(j.key)} />
                <span><b>{j.label}</b><span className="block text-xs text-slate-500">{j.desc}</span></span>
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-400">Everyone approved can see Dashboard, Shipments, Customers and their own Attendance.</p>
        </div>

        <div>
          <div className="label">Location access</div>
          <label className="mb-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={allLocs || isAdmin} disabled={isAdmin} onChange={(e) => setAllLocs(e.target.checked)} />
            All locations {isAdmin && <span className="text-xs text-slate-400">(admins always see all)</span>}
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            {locations.map((l) => {
              const on = locs.includes(l.id)
              return (
                <div key={l.id} className={`flex items-center justify-between rounded-lg border px-3 py-2 text-sm ${on ? 'border-brand-500 bg-brand-50' : 'border-slate-200'}`}>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="checkbox" checked={on} onChange={() => toggleLoc(l.id)} />
                    <span><b>{l.name}</b> <span className="text-xs text-slate-500">{l.code} · {l.pincode}</span></span>
                  </label>
                  {on && (locs[0] === l.id
                    ? <span className="text-xs font-medium text-brand-700">Default</span>
                    : <button type="button" className="text-xs text-slate-500 hover:text-brand-600" onClick={() => makeDefault(l.id)}>Make default</button>)}
                </div>
              )
            })}
            {!locations.length && <p className="text-sm text-slate-400">No locations yet. Add them in Business Settings.</p>}
          </div>
          <p className="mt-1 text-xs text-slate-400">The default location's PIN is the sender PIN for this user's quick bookings.</p>
        </div>

        <div>
          <div className="label">Data history</div>
          {isAdmin ? <p className="text-sm text-slate-500">Admins always see the full history.</p> : (
            <>
              <div className="grid gap-2 sm:grid-cols-3">
                {DATA_WINDOWS.map((w) => (
                  <label key={w.key} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm ${win === w.key ? 'border-brand-500 bg-brand-50' : 'border-slate-200'}`}>
                    <input type="radio" className="mt-0.5" checked={win === w.key} onChange={() => setWin(w.key)} />
                    <span><b>{w.label}</b><span className="block text-xs text-slate-500">{w.desc}</span></span>
                  </label>
                ))}
              </div>
              {win === 'custom' && <input className="input mt-2 w-48" type="date" value={winFrom} onChange={(e) => setWinFrom(e.target.value)} />}
              <p className="mt-1 text-xs text-slate-400">
                Applies to every list and report: shipments, invoices and payments, bags, dockets, cash flow, payment notes, attendance and activity log.
                {win !== 'full' && ` This user will see records from ${dataStart({ jobs, data_window: win, data_from: winFrom || null }) ?? '…'} onwards.`}
              </p>
            </>
          )}
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save access'}</button>
        </div>
      </div>
    </div>
  )
}

export default function Users() {
  const { profile, refreshProfile } = useAuth()
  const [users, setUsers] = useState<Profile[] | null>(null)
  const [locations, setLocations] = useState<Location[]>([])
  const [filter, setFilter] = useState<'all' | 'pending' | 'active' | 'disabled'>('all')
  const [editing, setEditing] = useState<Profile | null>(null)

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
  const pending = users.filter((u) => u.status === 'pending').length
  const shown = filter === 'all' ? users : users.filter((u) => u.status === filter)
  const locName = (id: string) => locations.find((l) => l.id === id)?.name ?? '?'

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Users & access</h1>
        <p className="text-sm text-slate-500">Approve sign-ups, then use <b>Edit access</b> to set each person's permissions and locations.</p>
      </div>
      <div className="flex gap-2">
        {(['all', 'pending', 'active', 'disabled'] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`btn btn-sm capitalize ${filter === f ? 'bg-ink text-white' : 'btn-ghost'}`}>
            {f}{f === 'pending' && pending > 0 && ` (${pending})`}
          </button>
        ))}
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[860px]">
          <thead className="bg-slate-50"><tr><th className="th">User</th><th className="th">Status</th><th className="th">Permissions</th><th className="th">Locations</th><th className="th">Data history</th><th className="th" /></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map((u) => {
              const self = u.id === profile?.id
              const admin = u.jobs.includes('admin')
              return (
                <tr key={u.id} className="align-top">
                  <td className="td">
                    <div className="font-medium">{u.full_name || '—'} {self && <span className="text-xs text-slate-400">(you)</span>}</div>
                    <div className="text-xs text-slate-500">{u.email}</div>
                    <div className="text-xs text-slate-400">{u.phone} · joined {fmtDate(u.created_at)}</div>
                  </td>
                  <td className="td"><span className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${PILL[u.status]}`}>{u.status}</span></td>
                  <td className="td">
                    <div className="flex max-w-xs flex-wrap gap-1">
                      {u.jobs.map((j) => <span key={j} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{JOBS.find((x) => x.key === j)?.label ?? j}</span>)}
                      {!u.jobs.length && <span className="text-xs text-slate-400">None</span>}
                    </div>
                  </td>
                  <td className="td">
                    {admin || u.all_locations ? <span className="text-xs font-medium">All locations</span> : (
                      <div className="flex max-w-xs flex-wrap gap-1">
                        {(u.location_ids ?? []).map((id, i) => <span key={id} className={`rounded px-1.5 py-0.5 text-xs ${i === 0 ? 'bg-brand-100 text-brand-700' : 'bg-slate-100'}`}>{locName(id)}</span>)}
                        {!(u.location_ids ?? []).length && <span className="text-xs text-amber-700">None</span>}
                      </div>
                    )}
                  </td>
                  <td className="td text-xs">
                    {admin || !u.data_window || u.data_window === 'full'
                      ? <span className="text-slate-500">Full</span>
                      : <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">{DATA_WINDOWS.find((w) => w.key === u.data_window)?.label}{u.data_window === 'custom' && u.data_from ? ` ${u.data_from}` : ''}</span>}
                  </td>
                  <td className="td">
                    <div className="flex justify-end gap-1">
                      <button className="btn-primary btn-sm" onClick={() => setEditing(u)}>{u.status === 'pending' ? 'Review & approve' : 'Edit access'}</button>
                      {!self && u.status === 'active' && <button className="btn-ghost btn-sm text-red-600" onClick={() => quickStatus(u, 'disabled')}>Disable</button>}
                      {!self && u.status === 'disabled' && <button className="btn-ghost btn-sm" onClick={() => quickStatus(u, 'active')}>Enable</button>}
                    </div>
                  </td>
                </tr>
              )
            })}
            {!shown.length && <tr><td colSpan={6} className="p-8 text-center text-sm text-slate-400">No users here.</td></tr>}
          </tbody>
        </table>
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