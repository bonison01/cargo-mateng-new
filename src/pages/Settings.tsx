// /home/claude/cargoflow/src/pages/Settings.tsx
import { useEffect, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Building, Check, FileText, IndianRupee, MapPinned, Percent, SlidersHorizontal } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { CARRIER_LIST } from '../lib/network'
import { INDIAN_STATES, type CompanySettings } from '../lib/types'
import { Spinner } from '../components/ui'
import { Panel } from '../components/settings-ui'
import { applyPinToRecord } from '../components/pinRecord'
import LocationsManager from '../components/LocationsManager'
import PricingSettings, { type PricingTab } from '../components/PricingSettings'
import { cleanPhone, onPhone, phoneAttrs } from '../lib/phone'
import { Logo, LOGO_SRC } from '../components/Layout'
import { refreshBranding } from '../lib/branding'
import { LOGO_HEIGHT } from '../lib/logo'
import { ImageUp, Trash2 } from 'lucide-react'

type Section = 'company' | 'locations' | 'pricing' | 'defaults' | 'invoice'
const SECTIONS: { k: Section; label: string; short: string; desc: string; icon: typeof Building }[] = [
  { k: 'company', label: 'Company profile', short: 'Company', desc: 'Name, address, GSTIN', icon: Building },
  { k: 'locations', label: 'Locations', short: 'Locations', desc: 'Branches & warehouses', icon: MapPinned },
  { k: 'pricing', label: 'Pricing & charges', short: 'Pricing', desc: 'Zones, rate cards, extras', icon: IndianRupee },
  { k: 'defaults', label: 'Booking defaults', short: 'Defaults', desc: 'Tax, fuel, weights, PINs', icon: SlidersHorizontal },
  { k: 'invoice', label: 'Invoice & documents', short: 'Invoice', desc: 'Terms, SAC code', icon: FileText },
]

function F({ label, hint, children, className = '' }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return <label className={`block ${className}`}><span className="label">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}</label>
}
function Suffix({ children, unit }: { children: ReactNode; unit: string }) {
  return <div className="relative">{children}<span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">{unit}</span></div>
}

export default function Settings() {
  const [params, setParams] = useSearchParams()
  const section = (params.get('section') as Section) || 'company'
  const pricingTab = (params.get('tab') as PricingTab) || 'zones'
  const go = (k: Section, tab?: PricingTab) => setParams(tab ? { section: k, tab } : { section: k }, { replace: true })

  const [saved, setSaved] = useState<CompanySettings | null>(null)
  const [s, setS] = useState<CompanySettings | null>(null)
  const [status, setStatus] = useState<'' | 'saving' | 'saved' | string>('')
  useEffect(() => {
    supabase.from('company_settings').select('*').eq('id', 1).single().then(({ data }) => { setSaved(data as CompanySettings); setS(data as CompanySettings) })
  }, [])
  if (!s || !saved) return <Spinner />

  const dirty = JSON.stringify(s) !== JSON.stringify(saved)
  const set = (k: keyof CompanySettings, num = false) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setS({ ...s, [k]: num ? (e.target.value === '' ? 0 : Number(e.target.value)) : e.target.value })

  async function save() {
    setStatus('saving')
    const { id: _id, ...rest } = s!
    const { error } = await supabase.from('company_settings').update({ ...rest, updated_at: new Date().toISOString() }).eq('id', 1)
    if (error) return setStatus(error.message)
    setSaved(s); setStatus('saved'); setTimeout(() => setStatus(''), 2000)
    refreshBranding() // new logo shows everywhere straight away
  }
  const defaults = { docket: Number(s.default_docket_charge ?? 0), fuel: Number(s.default_fuel_pct ?? 0), gst: Number(s.default_gst_pct ?? 18) }
  const current = SECTIONS.find((x) => x.k === section)!

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-5">
        <h1>Business settings</h1>
        <p className="text-sm text-slate-500">Set up your company, branches and how bookings are priced.</p>
      </div>

      {/* phones / tablets: section pills */}
      <nav className="-mx-4 mb-5 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 lg:hidden">
        {SECTIONS.map(({ k, short, icon: I }) => (
          <button key={k} onClick={() => go(k)}
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium ring-1 transition ${section === k ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-200'}`}>
            <I size={16} /> {short}
          </button>
        ))}
      </nav>

      <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
        {/* desktop: section menu */}
        <nav className="hidden lg:sticky lg:top-24 lg:flex lg:flex-col lg:gap-1 lg:self-start">
          {SECTIONS.map(({ k, label, desc, icon: I }) => (
            <button key={k} onClick={() => go(k)}
              className={`flex shrink-0 items-start gap-3 rounded-xl px-3 py-2.5 text-left transition ${section === k ? 'bg-white shadow-sm ring-1 ring-slate-200' : 'hover:bg-white/60'}`}>
              <span className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg ${section === k ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-500'}`}><I size={18} /></span>
              <span>
                <span className={`block text-sm font-medium ${section === k ? 'text-ink' : 'text-slate-700'}`}>{label}</span>
                <span className="block text-xs text-slate-500">{desc}</span>
              </span>
            </button>
          ))}
        </nav>

        <div className="min-w-0 space-y-5 pb-32 lg:pb-24">
          {section === 'company' && (<>
            <LogoPanel s={s} onChange={(patch) => setS({ ...s, ...patch })} />
            <Panel title="Company profile" desc="Shown on invoices, receipts and labels.">
              <div className="grid gap-6 md:grid-cols-[1fr_260px]">
                <div className="grid gap-4 sm:grid-cols-2">
                  <F label="Company name" className="sm:col-span-2"><input className="input text-base font-medium" value={s.company_name} onChange={set('company_name')} /></F>
                  <F label="Address" className="sm:col-span-2"><textarea className="input" rows={2} value={s.address} onChange={set('address')} /></F>
                  <F label="PIN code" hint="City and state fill in automatically">
                    <input className="input font-mono" maxLength={6} value={s.pincode} onChange={(e) => applyPinToRecord(e.target.value.replace(/\D/g, ''), setS as React.Dispatch<React.SetStateAction<CompanySettings>>)} /></F>
                  <F label="City"><input className="input" value={s.city} onChange={set('city')} /></F>
                  <F label="State" hint="Decides CGST+SGST vs IGST"><select className="input" value={s.state} onChange={set('state')}><option value="">—</option>{INDIAN_STATES.map((x) => <option key={x}>{x}</option>)}</select></F>
                  <F label="Phone"><input className="input" {...phoneAttrs} value={cleanPhone(s.phone)} onChange={onPhone(set('phone'))} /></F>
                  <F label="Email" className="sm:col-span-2"><input className="input" type="email" value={s.email} onChange={set('email')} /></F>
                  <F label="GSTIN"><input className="input font-mono uppercase" maxLength={15} value={s.gstin} onChange={(e) => setS({ ...s, gstin: e.target.value.toUpperCase() })} /></F>
                  <F label="PAN"><input className="input font-mono uppercase" maxLength={10} value={s.pan} onChange={(e) => setS({ ...s, pan: e.target.value.toUpperCase() })} /></F>
                </div>
                <div>
                  <div className="label">Invoice header preview</div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4 text-[13px] shadow-sm">
                    <span className="mb-2 block"><Logo place="settingsPreview" tone="light" /></span>
                    <div className="text-base font-bold">{s.company_name || 'Your company'}</div>
                    <div className="whitespace-pre-line text-slate-600">{s.address}</div>
                    <div className="text-slate-600">{[s.city, s.state].filter(Boolean).join(', ')}{s.pincode && ` – ${s.pincode}`}</div>
                    <div className="text-slate-600">{[s.phone, s.email].filter(Boolean).join(' · ')}</div>
                    {s.gstin && <div className="mt-1 font-medium">GSTIN: {s.gstin}</div>}
                    <div className="mt-3 border-t-2 border-ink pt-1 text-right text-xs font-bold tracking-wide">TAX INVOICE</div>
                  </div>
                </div>
              </div>
            </Panel>
          </>)}

          {section === 'locations' && (
            <Panel title="Locations" desc="Branches, hubs and warehouses. A location's PIN is the sender PIN for quick bookings, and its GPS point is used for attendance.">
              <LocationsManager />
            </Panel>
          )}

          {section === 'pricing' && (
            <Panel title="Pricing & charges" desc="Bookings are priced automatically. PIN codes pick zones, the best rate card sets ₹/kg, and extra-charge rules add pickup, extra-mile, COD and so on. Staff can still override amounts on a booking.">
              <PricingSettings tab={pricingTab} setTab={(t) => go('pricing', t)} defaults={defaults} />
            </Panel>
          )}

          {section === 'defaults' && (
            <>
              <Panel title="Tax & charge defaults" desc="Used when a rate card doesn't set its own value.">
                <div className="grid gap-4 sm:grid-cols-3">
                  <F label="GST"><Suffix unit="%"><input className="input pr-8" type="number" step="0.01" value={s.default_gst_pct} onChange={set('default_gst_pct', true)} /></Suffix></F>
                  <F label="Fuel surcharge"><Suffix unit="%"><input className="input pr-8" type="number" step="0.01" value={s.default_fuel_pct} onChange={set('default_fuel_pct', true)} /></Suffix></F>
                  <F label="Docket charge"><Suffix unit="₹"><input className="input pr-8" type="number" step="0.01" value={s.default_docket_charge} onChange={set('default_docket_charge', true)} /></Suffix></F>
                </div>
              </Panel>
              <Panel title="Third-party bookings" desc="Carrier filled in for new bookings made while Third party is switched on (header, next to your name).">
                <div className="grid gap-4 sm:grid-cols-3">
                  <F label="Default carrier"><input className="input" list="carrier-list" value={s.default_carrier ?? ''} placeholder="India Post" onChange={set('default_carrier')} /></F>
                  <datalist id="carrier-list">{CARRIER_LIST.map((c) => <option key={c} value={c} />)}</datalist>
                </div>
              </Panel>
              <Panel title="Volumetric weight" desc="Volumetric kg = L × B × H (cm) ÷ divisor. Chargeable weight is the higher of actual and volumetric.">
                <div className="grid gap-4 sm:grid-cols-2">
                  <F label="Air divisor" hint="Common: 5000"><input className="input" type="number" value={s.vol_divisor_air} onChange={set('vol_divisor_air', true)} /></F>
                  <F label="Surface / Rail / Sea divisor" hint="Common: 4000–5000"><input className="input" type="number" value={s.vol_divisor_surface} onChange={set('vol_divisor_surface', true)} /></F>
                </div>
                <div className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
                  <Percent size={14} className="mr-1 inline" /> Example: a 50 × 40 × 30 cm box = <b>{(60000 / (s.vol_divisor_air || 5000)).toFixed(1)} kg</b> by air, <b>{(60000 / (s.vol_divisor_surface || 4000)).toFixed(1)} kg</b> by surface.
                </div>
              </Panel>
              <Panel title="Default route" desc="Prefilled on new bookings. Users with an assigned location use that location's PIN as origin instead.">
                <div className="grid gap-4 sm:grid-cols-2">
                  <F label="Fallback origin PIN"><input className="input font-mono" maxLength={6} value={s.default_origin_pincode ?? ''} onChange={set('default_origin_pincode')} /></F>
                  <F label="Default destination PIN"><input className="input font-mono" maxLength={6} value={s.default_destination_pincode ?? ''} onChange={set('default_destination_pincode')} /></F>
                </div>
              </Panel>
            </>
          )}

          {section === 'invoice' && (
            <Panel title="Invoice & documents" desc="Printed at the bottom of every tax invoice.">
              <div className="grid gap-6 md:grid-cols-[1fr_260px]">
                <div className="space-y-4">
                  <F label="SAC code" hint="996812 = courier services"><input className="input max-w-40 font-mono" value={s.sac_code} onChange={set('sac_code')} /></F>
                  <F label="Terms & conditions"><textarea className="input font-[inherit]" rows={8} value={s.invoice_terms} onChange={set('invoice_terms')} /></F>
                </div>
                <div>
                  <div className="label">Preview</div>
                  <div className="whitespace-pre-line rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-500 shadow-sm">
                    <b className="text-slate-700">Terms & conditions</b>{'\n'}{s.invoice_terms || '—'}
                    <div className="mt-6 text-right text-slate-700"><div className="mb-6 font-semibold">For {s.company_name}</div><span className="border-t border-slate-400 px-4 pt-1">Authorised signatory</span></div>
                  </div>
                </div>
              </div>
            </Panel>
          )}
        </div>
      </div>

      {/* sticky save bar for company / defaults / invoice */}
      {['company', 'defaults', 'invoice'].includes(section) && (dirty || status) && (
        <div className="fixed inset-x-0 bottom-20 z-30 flex justify-center px-4 lg:bottom-4 lg:pl-64">
          <div className="flex w-full max-w-xl flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl bg-ink px-4 py-3 text-sm text-white shadow-2xl sm:w-auto sm:px-5">
            {status === 'saved' ? <span className="flex items-center gap-2"><Check size={18} className="text-emerald-400" /> Saved</span>
              : <span className="min-w-0">{status && status !== 'saving' ? <span className="text-red-300">{status}</span> : <>Unsaved changes<span className="hidden sm:inline"> in {current.label.toLowerCase()}</span></>}</span>}
            {dirty && (
              <span className="flex items-center gap-3">
                <button className="text-slate-300 hover:text-white" onClick={() => setS(saved)}>Discard</button>
                <button className="rounded-lg bg-white px-4 py-1.5 font-medium text-ink hover:bg-slate-100" disabled={status === 'saving'} onClick={save}>
                  {status === 'saving' ? 'Saving…' : 'Save'}</button>
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/** Upload the company logo: one for the green menu / sign-in, one for white paper (invoices, labels). */
function LogoPanel({ s, onChange }: { s: CompanySettings; onChange: (p: Partial<CompanySettings>) => void }) {
  const [busy, setBusy] = useState<'' | 'dark' | 'light'>('')
  const [error, setError] = useState('')
  const scale = s.logo_scale ?? 100

  async function upload(kind: 'dark' | 'light', file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith('image/')) return setError('Choose an image file (PNG, SVG, JPG or WebP).')
    if (file.size > 2 * 1024 * 1024) return setError('Logo must be under 2 MB.')
    setBusy(kind); setError('')
    const ext = (file.name.split('.').pop() || 'png').toLowerCase()
    const path = `logo-${kind}-${Date.now()}.${ext}`
    const { error } = await supabase.storage.from('branding').upload(path, file, { contentType: file.type, upsert: true })
    setBusy('')
    if (error) return setError(error.message)
    const url = supabase.storage.from('branding').getPublicUrl(path).data.publicUrl
    onChange(kind === 'dark' ? { logo_dark_url: url } : { logo_light_url: url })
  }

  const Slot = ({ kind, title, hint, bg }: { kind: 'dark' | 'light'; title: string; hint: string; bg: string }) => {
    const url = kind === 'dark' ? s.logo_dark_url : s.logo_light_url
    const shown = url || (kind === 'dark' ? LOGO_SRC : s.logo_dark_url || LOGO_SRC)
    const h = Math.round(LOGO_HEIGHT[kind === 'dark' ? 'sidebar' : 'invoice'] * scale / 100)
    return (
      <div className="min-w-0">
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          <span className="text-sm font-medium">{title}</span>
          {!url && <span className="text-[11px] text-slate-400">{kind === 'dark' ? 'using public/logo.png' : 'using the logo for green'}</span>}
        </div>
        <div className={`grid h-32 place-items-center overflow-hidden rounded-xl border border-slate-200 p-4 ${bg}`}>
          <span className={kind === 'light' && !url ? 'rounded-lg bg-brand-600 px-2 py-1' : ''}>
            <img src={shown} alt="" className="block object-contain" style={{ height: h, width: 'auto', maxWidth: '100%' }} />
          </span>
        </div>
        <p className="mt-1.5 text-xs text-slate-500">{hint}</p>
        <div className="mt-2 flex gap-2">
          <label className="btn-ghost btn-sm cursor-pointer">
            <ImageUp size={14} /> {busy === kind ? 'Uploading…' : url ? 'Replace' : 'Upload'}
            <input type="file" accept="image/png,image/svg+xml,image/jpeg,image/webp" className="hidden" disabled={!!busy}
              onChange={(e) => { upload(kind, e.target.files?.[0]); e.target.value = '' }} />
          </label>
          {url && <button className="btn-ghost btn-sm text-red-600" onClick={() => onChange(kind === 'dark' ? { logo_dark_url: null } : { logo_light_url: null })}><Trash2 size={14} /> Remove</button>}
        </div>
      </div>
    )
  }

  return (
    <Panel title="Logo" desc="Shown in the menu, sign-in page, tracking page, invoices, receipts and labels. Never cropped. Use a PNG with a transparent background for the best result.">
      <div className="grid gap-6 sm:grid-cols-2">
        <Slot kind="dark" title="On green" bg="bg-brand-600" hint="Menu, sign-in and tracking pages. Usually a white logo." />
        <Slot kind="light" title="On white" bg="bg-white" hint="Invoices, receipts, labels and the phone top bar. Usually a coloured or dark logo. If empty, the logo for green is shown on a small green badge." />
      </div>
      <div className="mt-6">
        <div className="mb-1 flex items-center justify-between">
          <span className="label mb-0">Logo size</span>
          <span className="text-sm font-medium tabular-nums">{scale}%</span>
        </div>
        <input type="range" min={60} max={200} step={5} value={scale} onChange={(e) => onChange({ logo_scale: Number(e.target.value) })} className="w-full accent-[var(--color-brand-600)]" />
        <div className="mt-1 flex justify-between text-[11px] text-slate-400"><span>Smaller</span><button className="hover:text-ink" onClick={() => onChange({ logo_scale: 100 })}>Reset to 100%</button><span>Bigger</span></div>
      </div>
      {error && <p className="mt-3 rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      <p className="mt-3 text-xs text-slate-400">Changes apply everywhere after you press Save.</p>
    </Panel>
  )
}