// /home/claude/cargoflow/src/components/LocationsManager.tsx
import { useEffect, useState } from 'react'
import { Building2, Crosshair, MapPin, Pencil, Phone, Plus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { INDIAN_STATES, type Location } from '../lib/types'
import { applyPinToRecord } from './pinRecord'
import { Drawer, Empty, Toggle } from './settings-ui'
import { cleanPhone, onPhone, phoneAttrs } from '../lib/phone'

type Draft = Omit<Location, 'id'> & { id?: string }
const blank: Draft = { code: '', name: '', address: '', city: '', state: '', pincode: '', phone: '', gstin: '', latitude: null, longitude: null, geofence_m: 200, is_active: true, origin_pincodes: [] }

function LocationDrawer({ initial, onClose, onDone }: { initial: Draft; onClose: () => void; onDone: () => void }) {
  const [d, setD] = useState<Draft>(initial)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k: keyof Draft, num = false) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setD({ ...d, [k]: num ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value })

  function gps() {
    setMsg('Getting your current position…')
    navigator.geolocation?.getCurrentPosition(
      (p) => { setD((x) => ({ ...x, latitude: +p.coords.latitude.toFixed(6), longitude: +p.coords.longitude.toFixed(6) })); setMsg(`Captured (accuracy ±${Math.round(p.coords.accuracy)} m)`) },
      () => setMsg('Location permission denied.'), { enableHighAccuracy: true, timeout: 20000 })
  }
  async function save() {
    if (!d.code || !d.name || !/^\d{6}$/.test(d.pincode)) return setMsg('Code, name and a 6-digit PIN are required.')
    setBusy(true)
    const { id, ...rest } = d
    const row = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v === '' ? null : v]))
    row.origin_pincodes = d.origin_pincodes ?? []
    const { error } = id ? await supabase.from('locations').update(row).eq('id', id) : await supabase.from('locations').insert(row)
    setBusy(false)
    if (error) setMsg(error.message); else onDone()
  }

  return (
    <Drawer title={d.id ? `Edit ${d.name}` : 'New location'} subtitle="Branches, hubs and warehouses." onClose={onClose}
      footer={<>
        {msg && <span className="mr-auto text-sm text-slate-600">{msg}</span>}
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save location'}</button>
      </>}>
      <div className="grid grid-cols-3 gap-3">
        <label className="block"><span className="label">Code</span><input className="input font-mono uppercase" value={d.code} onChange={(e) => setD({ ...d, code: e.target.value.toUpperCase() })} placeholder="DEL" /></label>
        <label className="col-span-2 block"><span className="label">Name</span><input className="input" value={d.name} onChange={set('name')} placeholder="Delhi HQ" /></label>
      </div>
      <label className="block"><span className="label">Address</span><textarea className="input" rows={2} value={d.address ?? ''} onChange={set('address')} /></label>
      <div className="grid grid-cols-3 gap-3">
        <label className="block"><span className="label">PIN code</span>
          <input className="input font-mono" maxLength={6} value={d.pincode} onChange={(e) => applyPinToRecord(e.target.value.replace(/\D/g, ''), setD)} /></label>
        <label className="block"><span className="label">City</span><input className="input" value={d.city ?? ''} onChange={set('city')} /></label>
        <label className="block"><span className="label">State</span>
          <select className="input" value={d.state ?? ''} onChange={set('state')}><option value="">—</option>{INDIAN_STATES.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="block"><span className="label">Phone</span><input className="input" {...phoneAttrs} value={cleanPhone(d.phone)} onChange={onPhone(set('phone'))} /></label>
        <label className="col-span-2 block"><span className="label">GSTIN</span><input className="input uppercase" value={d.gstin ?? ''} onChange={set('gstin')} /></label>
      </div>
      <p className="-mt-2 text-xs text-slate-500">The PIN is used as the sender PIN for quick bookings by users of this location.</p>

      <OriginPins own={d.pincode} pins={d.origin_pincodes ?? []} onChange={(v) => setD({ ...d, origin_pincodes: v })} />

      <div className="rounded-xl bg-slate-50 p-4">
        <div className="mb-2 flex items-center justify-between">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Attendance geofence</div>
          <button type="button" className="btn-ghost btn-sm" onClick={gps}><Crosshair size={15} /> Use my current position</button>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <label className="block"><span className="label">Latitude</span><input className="input" type="number" step="any" value={d.latitude ?? ''} onChange={set('latitude', true)} /></label>
          <label className="block"><span className="label">Longitude</span><input className="input" type="number" step="any" value={d.longitude ?? ''} onChange={set('longitude', true)} /></label>
          <label className="block"><span className="label">Radius (m)</span><input className="input" type="number" min={20} value={d.geofence_m} onChange={set('geofence_m', true)} /></label>
        </div>
        <p className="mt-2 text-xs text-slate-500">Check-ins within this radius are marked on-site. Stand at the branch and tap “Use my current position”.</p>
      </div>
      <Toggle checked={d.is_active} onChange={(b) => setD({ ...d, is_active: b })} label="Active" hint="Inactive locations can't be assigned or used for new bookings." />
    </Drawer>
  )
}

/** Company locations as cards with a side-panel editor. */
export default function LocationsManager() {
  const { reloadLocations } = useAuth()
  const [rows, setRows] = useState<Location[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const load = () => supabase.from('locations').select('*').order('name').then(({ data }) => setRows((data as Location[]) ?? []))
  useEffect(() => { load() }, [])

  return (
    <>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-slate-500">{rows.length} location{rows.length === 1 ? '' : 's'}. Assign them to people in Users & Access.</p>
        <button className="btn-primary btn-sm" onClick={() => setDraft({ ...blank })}><Plus size={16} /> Add location</button>
      </div>
      {!rows.length ? (
        <Empty icon={<Building2 size={22} />} title="No locations yet" text="Add your first branch, e.g. Delhi HQ with PIN 110074."
          action={<button className="btn-primary btn-sm" onClick={() => setDraft({ ...blank })}><Plus size={16} /> Add location</button>} />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {rows.map((l) => (
            <button key={l.id} onClick={() => setDraft({ ...l })}
              className={`group rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-brand-300 hover:shadow-md ${l.is_active ? '' : 'opacity-50'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-ink px-2 py-0.5 font-mono text-xs font-semibold text-white">{l.code}</span>
                  <span className="font-semibold">{l.name}</span>
                  {!l.is_active && <span className="rounded bg-slate-200 px-1.5 text-xs">Inactive</span>}
                </div>
                <Pencil size={16} className="text-slate-300 group-hover:text-brand-600" />
              </div>
              <div className="mt-2 flex items-center gap-1.5 text-sm text-slate-600"><MapPin size={15} className="text-slate-400" />{[l.city, l.state].filter(Boolean).join(', ')} · <span className="font-mono">{l.pincode}</span></div>
              {l.phone && <div className="mt-1 flex items-center gap-1.5 text-sm text-slate-600"><Phone size={15} className="text-slate-400" />{l.phone}</div>}
              <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-500">
                <span>Shipments from PIN</span>
                {[l.pincode, ...(l.origin_pincodes ?? [])].map((p) => <span key={p} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">{p}</span>)}
              </div>
              <div className="mt-3">
                {l.latitude != null
                  ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">Attendance geofence · {l.geofence_m} m</span>
                  : <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800">GPS not set: check-ins can't be matched</span>}
              </div>
            </button>
          ))}
        </div>
      )}
      {draft && <LocationDrawer initial={draft} onClose={() => setDraft(null)} onDone={() => { setDraft(null); load(); reloadLocations() }} />}
    </>
  )
}

/** Extra sender PINs this location sees on the Shipments page. */
function OriginPins({ own, pins, onChange }: { own: string; pins: string[]; onChange: (v: string[]) => void }) {
  const [txt, setTxt] = useState('')
  const [err, setErr] = useState('')
  const add = () => {
    const found = txt.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean)
    const bad = found.filter((p) => !/^\d{6}$/.test(p))
    if (bad.length) { setErr(`Not a 6-digit PIN: ${bad.join(', ')}`); return }
    onChange([...new Set([...pins, ...found.filter((p) => p !== own)])].sort())
    setTxt(''); setErr('')
  }
  return (
    <div className="rounded-xl bg-slate-50 p-4">
      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Shipments page: bookings sent from</div>
      <p className="mb-2 text-xs text-slate-500">This location sees bookings whose <b>sender PIN</b> is listed here. Its own PIN is always included.</p>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {own && <span className="rounded-lg bg-ink px-2 py-1 font-mono text-xs font-semibold text-white" title="The location's own PIN">{own}</span>}
        {pins.map((p) => (
          <span key={p} className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 font-mono text-xs ring-1 ring-slate-200">
            {p}<button type="button" className="text-slate-400 hover:text-red-600" title="Remove" onClick={() => onChange(pins.filter((x) => x !== p))}>×</button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <input className="input font-mono" placeholder="Add PINs, e.g. 795103, 795004" value={txt} inputMode="numeric"
          onChange={(e) => setTxt(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
        <button type="button" className="btn-ghost shrink-0" onClick={add} disabled={!txt.trim()}><Plus size={15} /> Add</button>
      </div>
      {err && <p className="mt-1 text-xs text-red-600">{err}</p>}
    </div>
  )
}