// /home/claude/cargoflow/src/pages/Settings.tsx
import { useEffect, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Building, Check, FileText, IndianRupee, MapPinned, Percent, SlidersHorizontal } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { INDIAN_STATES, type CompanySettings } from '../lib/types'
import { Spinner } from '../components/ui'
import { Panel } from '../components/settings-ui'
import { applyPinToRecord } from '../components/pinRecord'
import LocationsManager from '../components/LocationsManager'
import PricingSettings, { type PricingTab } from '../components/PricingSettings'
import { cleanPhone, onPhone, phoneAttrs } from '../lib/phone'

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
          {section === 'company' && (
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
                    <img src="/brand/mateng-wordmark-green.png" alt="" className="mb-2 h-6 w-auto" />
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
          )}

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