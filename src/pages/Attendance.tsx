// /home/claude/cargoflow/src/pages/Attendance.tsx
import { Ic } from '../components/icons'
import { Fragment, useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { compressImage, usePhotoUrls } from '../lib/photos'
import { fmtDate } from '../lib/charges'
import type { Attendance as Punch, Location, Profile } from '../lib/types'
import { Spinner } from '../components/ui'

const BUCKET = 'attendance-photos'
const istToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)
const time = (d?: string | null) => (d ? new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—')
const hours = (a?: string | null, b?: string | null) => {
  if (!a || !b) return '—'
  const m = Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000))
  return `${Math.floor(m / 60)}h ${m % 60}m`
}
const mapLink = (p: { latitude: number; longitude: number }) => `https://maps.google.com/?q=${p.latitude},${p.longitude}`

interface Daily { user_id: string; day: string; first_in: string | null; last_out: string | null; punches: number; all_on_site: boolean; location_id: string | null }

function getPosition(): Promise<GeolocationPosition> {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('This device/browser does not support location.'))
    navigator.geolocation.getCurrentPosition(res, (e) => rej(new Error(
      e.code === 1 ? 'Location permission denied. Allow location for this site in your browser settings and try again.' : 'Could not get your location. Try again outdoors or with GPS on.',
    )), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 })
  })
}

function PunchCard({ onDone }: { onDone: () => void }) {
  const { profile } = useAuth()
  const [today, setToday] = useState<Punch[]>([])
  const [pos, setPos] = useState<GeolocationPosition | null>(null)
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null)
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<Punch | null>(null)

  const load = useCallback(async () => {
    const start = new Date(`${istToday()}T00:00:00+05:30`).toISOString()
    const { data } = await supabase.from('attendance').select('*').eq('user_id', profile!.id).gte('at', start).order('at')
    setToday((data as Punch[]) ?? [])
  }, [profile])
  useEffect(() => { load() }, [load])

  const next: 'in' | 'out' = today[today.length - 1]?.kind === 'in' ? 'out' : 'in'

  async function locate() {
    setError(''); setBusy(true)
    try { setPos(await getPosition()) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  async function confirm() {
    if (!pos) return
    setBusy(true); setError('')
    try {
      let photo_path: string | null = null
      if (photo) {
        const blob = await compressImage(photo.file, 900, 0.75)
        photo_path = `${profile!.id}/${istToday()}-${crypto.randomUUID()}.jpg`
        const { error } = await supabase.storage.from(BUCKET).upload(photo_path, blob, { contentType: 'image/jpeg' })
        if (error) throw error
      }
      const { data, error } = await supabase.from('attendance').insert({
        kind: next, latitude: pos.coords.latitude, longitude: pos.coords.longitude,
        accuracy_m: Math.round(pos.coords.accuracy), photo_path, notes: notes || null,
      }).select('*').single()
      if (error) throw error
      setResult(data as Punch); setPos(null); setPhoto(null); setNotes('')
      load(); onDone()
    } catch (e) {
      setError((e as Error).message)
    } finally { setBusy(false) }
  }

  const firstIn = today.find((p) => p.kind === 'in')
  const lastOut = [...today].reverse().find((p) => p.kind === 'out')

  return (
    <div className="card space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs uppercase tracking-wide text-slate-500">Today · {fmtDate(istToday())}</div>
          <div className="mt-1 text-sm">In <b>{time(firstIn?.at)}</b> · Out <b>{time(lastOut?.at)}</b> · Worked <b>{hours(firstIn?.at, lastOut?.at)}</b></div>
        </div>
        <span className={`rounded-full px-3 py-1 text-sm font-medium ${next === 'out' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
          {next === 'out' ? '● Checked in' : '○ Not checked in'}
        </span>
      </div>

      {result && (
        <p className={`rounded-lg p-3 text-sm ${result.within_geofence === false ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`}>
          ✓ Checked {result.kind} at {time(result.at)}
          {result.distance_m != null && ` · ${Math.round(result.distance_m)} m from branch`}
          {result.within_geofence === false && ' — outside the branch area, marked as off-site'}
        </p>
      )}

      {!pos ? (
        <button className="btn-primary w-full py-3 text-base" disabled={busy} onClick={locate}>
          {busy ? 'Getting location…' : next === 'in' ? 'Check in' : 'Check out'}
        </button>
      ) : (
        <div className="space-y-3 rounded-lg border border-slate-200 p-4">
          <div className="text-sm">
            <Ic.Pin /> Location captured (±{Math.round(pos.coords.accuracy)} m) ·{' '}
            <a className="text-brand-600" target="_blank" rel="noreferrer" href={mapLink(pos.coords)}>view on map ↗</a>
          </div>
          <div className="flex items-center gap-3">
            {photo
              ? <div className="relative h-20 w-20 overflow-hidden rounded-lg border"><img src={photo.url} className="h-full w-full object-cover" />
                  <button className="absolute right-0.5 top-0.5 rounded bg-black/60 px-1 text-xs text-white" onClick={() => setPhoto(null)}>✕</button></div>
              : <label className="grid h-20 w-20 cursor-pointer place-items-center rounded-lg border-2 border-dashed border-slate-300 text-center text-xs text-slate-500">
                  <Ic.Camera /> <br />Selfie<br />(optional)
                  <input type="file" accept="image/*" capture="user" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) setPhoto({ file: f, url: URL.createObjectURL(f) }) }} />
                </label>}
            <input className="input flex-1" placeholder="Note (optional) e.g. field visit" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <div className="flex gap-2">
            <button className="btn-ghost flex-1" onClick={() => setPos(null)}>Cancel</button>
            <button className="btn-primary flex-1" disabled={busy} onClick={confirm}>{busy ? 'Saving…' : `Confirm check-${next}`}</button>
          </div>
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  )
}

function PunchList({ punches, locations }: { punches: Punch[]; locations: Location[] }) {
  const urls = usePhotoUrls(punches.map((p) => p.photo_path).filter(Boolean) as string[], BUCKET)
  return (
    <div className="space-y-2 bg-slate-50 p-3">
      {punches.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center gap-3 text-sm">
          {p.photo_path && urls[p.photo_path]
            ? <a href={urls[p.photo_path]} target="_blank" rel="noreferrer"><img src={urls[p.photo_path]} className="h-10 w-10 rounded object-cover" /></a>
            : <span className="grid h-10 w-10 place-items-center rounded bg-slate-200 text-xs text-slate-400">—</span>}
          <b className="w-10 uppercase">{p.kind}</b>
          <span>{time(p.at)}</span>
          <span className="text-slate-500">{locations.find((l) => l.id === p.location_id)?.name ?? 'No branch'}{p.distance_m != null && ` · ${Math.round(p.distance_m)} m`}</span>
          {p.within_geofence === false && <span className="rounded bg-amber-100 px-1.5 text-xs text-amber-800">off-site</span>}
          <a className="text-brand-600" target="_blank" rel="noreferrer" href={mapLink(p)}>map ↗</a>
          {p.notes && <span className="text-slate-500">“{p.notes}”</span>}
        </div>
      ))}
    </div>
  )
}

function Report({ mine }: { mine: boolean }) {
  const { profile } = useAuth()
  const [from, setFrom] = useState(mine ? new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10) : istToday())
  const [to, setTo] = useState(istToday())
  const [user, setUser] = useState(mine ? profile!.id : '')
  const [loc, setLoc] = useState('')
  const [rows, setRows] = useState<Daily[] | null>(null)
  const [users, setUsers] = useState<Profile[]>([])
  const [locations, setLocations] = useState<Location[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [punches, setPunches] = useState<Punch[]>([])

  useEffect(() => {
    supabase.from('locations').select('*').order('name').then(({ data }) => setLocations((data as Location[]) ?? []))
    if (!mine) supabase.from('profiles').select('*').eq('status', 'active').order('full_name').then(({ data }) => setUsers((data as Profile[]) ?? []))
  }, [mine])

  const load = useCallback(async () => {
    let qb = supabase.from('attendance_daily').select('*').gte('day', from).lte('day', to).order('day', { ascending: false })
    if (user) qb = qb.eq('user_id', user)
    if (loc) qb = qb.eq('location_id', loc)
    const { data } = await qb
    setRows((data as Daily[]) ?? [])
  }, [from, to, user, loc])
  useEffect(() => { load() }, [load])

  async function expand(r: Daily) {
    const key = r.user_id + r.day
    if (open === key) return setOpen(null)
    const start = new Date(`${r.day}T00:00:00+05:30`), end = new Date(start.getTime() + 864e5)
    const { data } = await supabase.from('attendance').select('*').eq('user_id', r.user_id)
      .gte('at', start.toISOString()).lt('at', end.toISOString()).order('at')
    setPunches((data as Punch[]) ?? []); setOpen(key)
  }

  function exportCsv() {
    const name = (id: string) => users.find((u) => u.id === id)?.full_name ?? id
    const lines = [['Date', 'Employee', 'Branch', 'In', 'Out', 'Hours', 'Punches', 'On site'].join(',')]
    for (const r of rows ?? []) lines.push([r.day, name(r.user_id), locations.find((l) => l.id === r.location_id)?.name ?? '', time(r.first_in), time(r.last_out), hours(r.first_in, r.last_out), r.punches, r.all_on_site ? 'Yes' : 'No'].map((v) => `"${v}"`).join(','))
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })); a.download = `attendance-${from}-to-${to}.csv`; a.click()
  }

  const present = new Set((rows ?? []).filter((r) => r.day === istToday()).map((r) => r.user_id)).size

  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <label className="block"><span className="label">From</span><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="block"><span className="label">To</span><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        {!mine && (
          <>
            <label className="block"><span className="label">Employee</span>
              <select className="input" value={user} onChange={(e) => setUser(e.target.value)}><option value="">Everyone</option>{users.map((u) => <option key={u.id} value={u.id}>{u.full_name || u.email}</option>)}</select></label>
            <label className="block"><span className="label">Branch</span>
              <select className="input" value={loc} onChange={(e) => setLoc(e.target.value)}><option value="">All</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
            <button className="btn-ghost" onClick={exportCsv}><Ic.Download /> CSV</button>
            <span className="ml-auto text-sm text-slate-500">Present today: <b className="text-ink">{present}</b> / {users.length}</span>
          </>
        )}
      </div>
      <div className="card overflow-x-auto">
        {!rows ? <Spinner /> : (
          <table className="w-full min-w-[720px]">
            <thead className="bg-slate-50"><tr>
              <th className="th">Date</th>{!mine && <th className="th">Employee</th>}<th className="th">Branch</th>
              <th className="th">In</th><th className="th">Out</th><th className="th">Hours</th><th className="th">Site</th><th className="th" />
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const key = r.user_id + r.day
                return (
                  <Fragment key={key}>
                    <tr className="cursor-pointer hover:bg-slate-50" onClick={() => expand(r)}>
                      <td className="td">{fmtDate(r.day)}</td>
                      {!mine && <td className="td font-medium">{users.find((u) => u.id === r.user_id)?.full_name ?? '—'}</td>}
                      <td className="td">{locations.find((l) => l.id === r.location_id)?.name ?? '—'}</td>
                      <td className="td">{time(r.first_in)}</td>
                      <td className="td">{r.last_out ? time(r.last_out) : <span className="text-amber-700">no check-out</span>}</td>
                      <td className="td">{hours(r.first_in, r.last_out)}</td>
                      <td className="td">{r.all_on_site ? <span className="text-emerald-700">On site</span> : <span className="text-amber-700">Off-site punch</span>}</td>
                      <td className="td text-xs text-slate-400">{r.punches} punch{r.punches > 1 ? 'es' : ''} {open === key ? '▲' : '▼'}</td>
                    </tr>
                    {open === key && <tr><td colSpan={mine ? 7 : 8}><PunchList punches={punches} locations={locations} /></td></tr>}
                  </Fragment>
                )
              })}
              {!rows.length && <tr><td colSpan={8} className="p-8 text-center text-sm text-slate-400">No attendance in this range.</td></tr>}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

export default function Attendance() {
  const { hasJob } = useAuth()
  const canSeeAll = hasJob('admin', 'hr')
  const [tab, setTab] = useState<'me' | 'all'>('me')
  const [refresh, setRefresh] = useState(0)

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold">Attendance</h1><p className="text-sm text-slate-500">Check in and out with your location. A selfie is optional.</p></div>
        {canSeeAll && (
          <div className="flex gap-1">
            <button className={`btn btn-sm ${tab === 'me' ? 'bg-ink text-white' : 'btn-ghost'}`} onClick={() => setTab('me')}>My attendance</button>
            <button className={`btn btn-sm ${tab === 'all' ? 'bg-ink text-white' : 'btn-ghost'}`} onClick={() => setTab('all')}>Team report</button>
          </div>
        )}
      </div>
      {tab === 'me' ? (
        <>
          <PunchCard onDone={() => setRefresh(refresh + 1)} />
          <h2 className="pt-2 text-sm font-semibold text-slate-600">Last 30 days</h2>
          <Report key={refresh} mine />
        </>
      ) : <Report mine={false} />}
    </div>
  )
}