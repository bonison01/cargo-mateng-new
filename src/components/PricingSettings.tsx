// /home/claude/cargoflow/src/components/PricingSettings.tsx
import { useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, ArrowRight, Calculator, Map, Pencil, Plus, Receipt, Route, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { computeCharges, inr } from '../lib/charges'
import { CHARGE_KEYS, INDIAN_STATES, MODES, SERVICES, type ChargeFields } from '../lib/types'
import {
  CALC_LABEL, TARGET_LABEL, WHEN_LABEL, explainNoMatch, loadRates, quote,
  type ChargeRule, type RateCard, type RateData, type RuleCalc, type RuleTarget, type RuleWhen, type Zone,
} from '../lib/rates'
import { getNetwork, useNetwork } from '../lib/network'
import { ChipInput, Drawer, Empty, Toggle } from './settings-ui'

type Defaults = { docket: number; fuel: number; gst: number }
const numOrNull = (v: string) => (v === '' ? null : Number(v))

async function saveRow(table: string, id: string | undefined, row: Record<string, unknown>) {
  // New zones / rate cards / rules belong to the side switched on in the header (own network or third party).
  const { error } = id ? await supabase.from(table).update(row).eq('id', id) : await supabase.from(table).insert({ ...row, is_third_party: getNetwork() === 'tp' })
  return error?.message ?? ''
}
async function deleteRow(table: string, id: string) {
  const { error } = await supabase.from(table).delete().eq('id', id)
  return error?.message ?? ''
}

function Field({ label, hint, children, className = '' }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return <label className={`block ${className}`}><span className="label">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}</label>
}
function Footer({ onDelete, onCancel, onSave, busy, error }: { onDelete?: () => void; onCancel: () => void; onSave: () => void; busy: boolean; error: string }) {
  return (
    <>
      {onDelete && <button type="button" className="mr-auto inline-flex items-center gap-1.5 text-sm text-red-600 hover:underline" onClick={onDelete}><Trash2 size={15} /> Delete</button>}
      {error && <span className="mr-2 text-sm text-red-600">{error}</span>}
      <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
      <button type="button" className="btn-primary" disabled={busy} onClick={onSave}>{busy ? 'Saving…' : 'Save'}</button>
    </>
  )
}

/* ─────────────── Zones ─────────────── */
function ZoneDrawer({ zone, count, onClose, onDone }: { zone: Partial<Zone>; count: number; onClose: () => void; onDone: () => void }) {
  const [z, setZ] = useState({ code: zone.code ?? '', name: zone.name ?? '', pin_prefixes: zone.pin_prefixes ?? [], states: zone.states ?? [], is_oda: !!zone.is_oda, sort_order: zone.sort_order ?? count })
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const save = async () => {
    if (!z.code || !z.name) return setError('Code and name are required')
    if (z.pin_prefixes.some((p) => !/^\d{1,6}$/.test(p))) return setError('PIN prefixes must be 1–6 digits')
    setBusy(true); const e = await saveRow('zones', zone.id, z); setBusy(false)
    if (e) setError(e); else onDone()
  }
  const del = async () => { if (confirm(`Delete zone ${z.code}? Rate cards for it are deleted too.`)) { const e = await deleteRow('zones', zone.id!); if (e) setError(e); else onDone() } }
  return (
    <Drawer title={zone.id ? `Edit zone ${zone.code}` : 'New zone'} subtitle="A zone is a group of PIN codes priced the same way." onClose={onClose}
      footer={<Footer onDelete={zone.id ? del : undefined} onCancel={onClose} onSave={save} busy={busy} error={error} />}>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Code"><input className="input font-mono uppercase" value={z.code} onChange={(e) => setZ({ ...z, code: e.target.value.toUpperCase() })} placeholder="NE" /></Field>
        <Field label="Name" className="col-span-2"><input className="input" value={z.name} onChange={(e) => setZ({ ...z, name: e.target.value })} placeholder="North East" /></Field>
      </div>
      <Field label="PIN code prefixes" hint="Type and press Enter. 2 digits = a whole region (78 = Assam), 3 digits = a district (795 = Manipur), 6 digits = one PIN. The longest match wins.">
        <ChipInput mono value={z.pin_prefixes} onChange={(v) => setZ({ ...z, pin_prefixes: v })} placeholder="e.g. 78, 79, 795" />
      </Field>
      <Field label="States (fallback)" hint="Used only when no prefix matches a PIN.">
        <ChipInput value={z.states} onChange={(v) => setZ({ ...z, states: v })} placeholder="Choose states" suggestions={INDIAN_STATES} />
      </Field>
      <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
        <Toggle checked={z.is_oda} onChange={(b) => setZ({ ...z, is_oda: b })} label="Extra-mile (ODA) zone"
          hint="Only for remote PINs that cost extra. An extra-mile zone is NOT used as a rate-card route; the PIN's normal zone sets the rate, and extra-mile charge rules are added on top." />
      </div>
      <Field label="Display order"><input className="input w-28" type="number" value={z.sort_order} onChange={(e) => setZ({ ...z, sort_order: Number(e.target.value) })} /></Field>
    </Drawer>
  )
}

function ZonesView({ data, reload }: { data: RateData; reload: () => void }) {
  const [edit, setEdit] = useState<Partial<Zone> | null>(null)
  return (
    <>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-slate-500">PIN codes are grouped into zones. Rate cards then price zone → zone.</p>
        <button className="btn-primary btn-sm" onClick={() => setEdit({})}><Plus size={16} /> Add zone</button>
      </div>
      {!data.zones.length ? (
        <Empty icon={<Map size={22} />} title="No zones yet" text="Start with your main regions, e.g. Delhi NCR (11, 1220, 201) and North East (78, 79)."
          action={<button className="btn-primary btn-sm" onClick={() => setEdit({})}><Plus size={16} /> Add first zone</button>} />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.zones.map((z) => (
            <button key={z.id} onClick={() => setEdit(z)}
              className="group rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-brand-300 hover:shadow-md">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-ink px-2 py-0.5 font-mono text-xs font-semibold text-white">{z.code}</span>
                  <span className="font-semibold">{z.name}</span>
                  {z.is_oda && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Extra-mile</span>}
                </div>
                <Pencil size={16} className="text-slate-300 group-hover:text-brand-600" />
              </div>
              <div className="mt-3 flex flex-wrap gap-1">
                {z.pin_prefixes.slice(0, 10).map((p) => <span key={p} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">{p}</span>)}
                {z.pin_prefixes.length > 10 && <span className="text-xs text-slate-500">+{z.pin_prefixes.length - 10} more</span>}
                {!z.pin_prefixes.length && <span className="text-xs text-slate-400">No PIN prefixes</span>}
              </div>
              {z.states.length > 0 && <div className="mt-2 text-xs text-slate-500">States: {z.states.join(', ')}</div>}
            </button>
          ))}
        </div>
      )}
      {edit && <ZoneDrawer zone={edit} count={data.zones.length} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload() }} />}
    </>
  )
}

/* ─────────────── Rate cards ─────────────── */
function CardDrawer({ card, zones, defaults, onClose, onDone }: { card: Partial<RateCard>; zones: Zone[]; defaults: Defaults; onClose: () => void; onDone: () => void }) {
  const [c, setC] = useState({
    name: card.name ?? '', origin_zone_id: card.origin_zone_id ?? '', dest_zone_id: card.dest_zone_id ?? '',
    transport_mode: card.transport_mode ?? '', service_type: card.service_type ?? '',
    rate_per_kg: String(card.rate_per_kg ?? ''), min_weight: String(card.min_weight ?? ''), min_freight: String(card.min_freight ?? ''),
    docket_charge: card.docket_charge == null ? '' : String(card.docket_charge), fuel_pct: card.fuel_pct == null ? '' : String(card.fuel_pct),
    is_active: card.is_active ?? true, both_directions: card.both_directions ?? false,
  })
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const zn = (id: string) => (id ? zones.find((z) => z.id === id)?.name : 'Anywhere')
  const save = async () => {
    if (!(Number(c.rate_per_kg) > 0)) return setError('Enter a rate per kg')
    setBusy(true)
    const e = await saveRow('rate_cards', card.id, {
      name: c.name || `${zn(c.origin_zone_id)} → ${zn(c.dest_zone_id)}${c.transport_mode ? ` ${c.transport_mode}` : ''}`,
      origin_zone_id: c.origin_zone_id || null, dest_zone_id: c.dest_zone_id || null,
      transport_mode: c.transport_mode || null, service_type: c.service_type || null,
      rate_per_kg: Number(c.rate_per_kg), min_weight: Number(c.min_weight || 0), min_freight: Number(c.min_freight || 0),
      docket_charge: numOrNull(c.docket_charge), fuel_pct: numOrNull(c.fuel_pct), is_active: c.is_active, both_directions: c.both_directions,
    })
    setBusy(false); if (e) setError(e); else onDone()
  }
  const del = async () => { if (confirm('Delete this rate card?')) { const e = await deleteRow('rate_cards', card.id!); if (e) setError(e); else onDone() } }
  const zoneSel = (k: 'origin_zone_id' | 'dest_zone_id') => (
    <select className="input" value={c[k]} onChange={(e) => setC({ ...c, [k]: e.target.value })}>
      <option value="">Anywhere</option>
      {zones.map((z) => <option key={z.id} value={z.id} disabled={z.is_oda}>{z.code} · {z.name}{z.is_oda ? ' (extra-mile: use in Extra charges)' : ''}</option>)}
    </select>
  )
  const odaCount = zones.filter((z) => z.is_oda).length
  const eg = 10
  const egFreight = Math.max(Number(c.rate_per_kg || 0) * Math.max(eg, Number(c.min_weight || 0)), Number(c.min_freight || 0))
  return (
    <Drawer title={card.id ? 'Edit rate card' : 'New rate card'} subtitle="The most specific matching card is used for a booking." onClose={onClose}
      footer={<Footer onDelete={card.id ? del : undefined} onCancel={onClose} onSave={save} busy={busy} error={error} />}>
      <div className="rounded-xl bg-slate-50 p-4">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Route</div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <Field label="From">{zoneSel('origin_zone_id')}</Field>
          <ArrowRight className="mb-2.5 text-slate-400" size={20} />
          <Field label="To">{zoneSel('dest_zone_id')}</Field>
        </div>
        {odaCount > 0 && <p className="mt-2 text-xs text-amber-700">Extra-mile zones are greyed out: they don't set a rate, they only add extra charges. Turn off “Extra-mile” on a zone to price it here.</p>}
        <div className="mt-3"><Toggle checked={c.both_directions} onChange={(b) => setC({ ...c, both_directions: b })} label="Both directions"
          hint={`Also price ${zn(c.dest_zone_id)} → ${zn(c.origin_zone_id)} with this card.`} /></div>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Field label="Mode"><select className="input" value={c.transport_mode} onChange={(e) => setC({ ...c, transport_mode: e.target.value })}><option value="">Any mode</option>{MODES.map((m) => <option key={m}>{m}</option>)}</select></Field>
          <Field label="Service"><select className="input" value={c.service_type} onChange={(e) => setC({ ...c, service_type: e.target.value })}><option value="">Any service</option>{SERVICES.map((m) => <option key={m}>{m}</option>)}</select></Field>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Rate per kg (₹)" className="col-span-1"><input className="input text-lg font-semibold" type="number" min={0} step="0.01" value={c.rate_per_kg} onChange={(e) => setC({ ...c, rate_per_kg: e.target.value })} /></Field>
        <Field label="Minimum weight (kg)"><input className="input" type="number" min={0} step="0.5" value={c.min_weight} onChange={(e) => setC({ ...c, min_weight: e.target.value })} placeholder="0" /></Field>
        <Field label="Minimum freight (₹)"><input className="input" type="number" min={0} value={c.min_freight} onChange={(e) => setC({ ...c, min_freight: e.target.value })} placeholder="0" /></Field>
        <Field label="Docket (₹)" hint={`Blank = default ₹${defaults.docket}`}><input className="input" type="number" min={0} value={c.docket_charge} onChange={(e) => setC({ ...c, docket_charge: e.target.value })} placeholder={String(defaults.docket)} /></Field>
        <Field label="Fuel surcharge (%)" hint={`Blank = default ${defaults.fuel}%`}><input className="input" type="number" min={0} step="0.1" value={c.fuel_pct} onChange={(e) => setC({ ...c, fuel_pct: e.target.value })} placeholder={String(defaults.fuel)} /></Field>
      </div>
      <Field label="Name (optional)"><input className="input" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} placeholder="Auto-named from the route" /></Field>
      <Toggle checked={c.is_active} onChange={(b) => setC({ ...c, is_active: b })} label="Active" hint="Inactive cards are ignored when pricing." />
      <div className="rounded-xl border border-brand-100 bg-brand-50/50 p-4 text-sm">
        Example: a {eg} kg booking → freight <b>{inr(egFreight)}</b>{Number(c.min_weight) > eg && ` (billed at ${c.min_weight} kg)`}
      </div>
    </Drawer>
  )
}

function CardsView({ data, defaults, reload }: { data: RateData; defaults: Defaults; reload: () => void }) {
  const [edit, setEdit] = useState<Partial<RateCard> | null>(null)
  const zone = (id: string | null) => (id ? data.zones.find((z) => z.id === id) : null)
  const hasCatchAll = data.cards.some((c) => c.is_active && !c.origin_zone_id && !c.dest_zone_id && !c.transport_mode && !c.service_type)
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">₹/kg and minimums per route. The most specific card wins (zones before mode/service).</p>
        <button className="btn-primary btn-sm" onClick={() => setEdit({})}><Plus size={16} /> Add rate card</button>
      </div>
      {!hasCatchAll && data.cards.length > 0 && (
        <p className="mb-3 rounded-lg bg-amber-50 px-4 py-2.5 text-sm text-amber-900">Tip: add a catch-all card (Anywhere → Anywhere) so every route gets a price.</p>
      )}
      {!data.cards.length ? (
        <Empty icon={<Route size={22} />} title="No rate cards yet" text="Add a catch-all card first (Anywhere → Anywhere), then specific routes like Delhi NCR → North East."
          action={<button className="btn-primary btn-sm" onClick={() => setEdit({})}><Plus size={16} /> Add first rate card</button>} />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200">
          {data.cards.map((c, i) => {
            const o = zone(c.origin_zone_id), d = zone(c.dest_zone_id)
            return (
              <button key={c.id} onClick={() => setEdit(c)}
                className={`group grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-4 py-3.5 text-left sm:flex sm:flex-wrap hover:bg-slate-50 ${i ? 'border-t border-slate-100' : ''} ${c.is_active ? '' : 'opacity-50'}`}>
                <div className="min-w-0 sm:min-w-[220px] sm:flex-1">
                  <div className="flex items-center gap-2 font-medium">
                    <span>{o ? o.name : 'Anywhere'}</span>{c.both_directions ? <ArrowLeftRight size={15} className="text-brand-500" /> : <ArrowRight size={15} className="text-slate-400" />}<span>{d ? d.name : 'Anywhere'}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5">{c.transport_mode ?? 'Any mode'}</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5">{c.service_type ?? 'Any service'}</span>
                    {!c.is_active && <span className="rounded bg-slate-200 px-1.5 py-0.5">Inactive</span>}
                  </div>
                </div>
                <div className="text-right sm:w-28"><div className="text-lg font-bold">{inr(c.rate_per_kg)}</div><div className="text-xs text-slate-500">per kg</div></div>
                <div className="col-span-2 text-xs text-slate-600 sm:col-span-1 sm:w-40">
                  <div>{Number(c.min_weight) || Number(c.min_freight) ? `Min ${[Number(c.min_weight) ? `${c.min_weight} kg` : '', Number(c.min_freight) ? inr(c.min_freight) : ''].filter(Boolean).join(' · ')}` : 'No minimum'}</div>
                  <div>Docket {inr(c.docket_charge ?? defaults.docket)} · Fuel {c.fuel_pct ?? defaults.fuel}%</div>
                </div>
                <Pencil size={16} className="hidden text-slate-300 group-hover:text-brand-600 sm:block" />
              </button>
            )
          })}
        </div>
      )}
      {edit && <CardDrawer card={edit} zones={data.zones} defaults={defaults} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload() }} />}
    </>
  )
}

/* ─────────────── Extra charge rules ─────────────── */
function ruleSentence(r: Pick<ChargeRule, 'calc' | 'amount' | 'min_amount'>) {
  const a = Number(r.amount)
  const base = { fixed: inr(a), per_kg: `${inr(a)} / kg`, per_box: `${inr(a)} / box`, pct_freight: `${a}% of freight`, pct_declared: `${a}% of declared value`, pct_cod: `${a}% of COD amount` }[r.calc]
  return `${base}${Number(r.min_amount) ? `, min ${inr(r.min_amount)}` : ''}`
}

function RuleDrawer({ rule, zones, onClose, onDone }: { rule: Partial<ChargeRule>; zones: Zone[]; onClose: () => void; onDone: () => void }) {
  const [r, setR] = useState({
    name: rule.name ?? '', target: (rule.target ?? 'handling_charge') as RuleTarget, calc: (rule.calc ?? 'fixed') as RuleCalc,
    amount: String(rule.amount ?? ''), min_amount: String(rule.min_amount ?? ''), applies_when: (rule.applies_when ?? 'always') as RuleWhen,
    origin_zone_id: rule.origin_zone_id ?? '', dest_zone_id: rule.dest_zone_id ?? '', transport_mode: rule.transport_mode ?? '', is_active: rule.is_active ?? true,
  })
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const pct = r.calc.startsWith('pct')
  const save = async () => {
    if (!(Number(r.amount) > 0)) return setError('Enter an amount')
    setBusy(true)
    const e = await saveRow('charge_rules', rule.id, {
      ...r, name: r.name || TARGET_LABEL[r.target], amount: Number(r.amount), min_amount: Number(r.min_amount || 0),
      origin_zone_id: r.origin_zone_id || null, dest_zone_id: r.dest_zone_id || null, transport_mode: r.transport_mode || null,
    })
    setBusy(false); if (e) setError(e); else onDone()
  }
  const del = async () => { if (confirm('Delete this charge rule?')) { const e = await deleteRow('charge_rules', rule.id!); if (e) setError(e); else onDone() } }
  return (
    <Drawer title={rule.id ? 'Edit extra charge' : 'New extra charge'} subtitle="Added automatically to bookings that match." onClose={onClose}
      footer={<Footer onDelete={rule.id ? del : undefined} onCancel={onClose} onSave={save} busy={busy} error={error} />}>
      <Field label="Name"><input className="input" value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} placeholder="e.g. Door pickup" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Charge line"><select className="input" value={r.target} onChange={(e) => setR({ ...r, target: e.target.value as RuleTarget })}>
          {Object.entries(TARGET_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Calculated as"><select className="input" value={r.calc} onChange={(e) => setR({ ...r, calc: e.target.value as RuleCalc })}>
          {Object.entries(CALC_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label={pct ? 'Percentage (%)' : 'Amount (₹)'}><input className="input text-lg font-semibold" type="number" min={0} step="0.01" value={r.amount} onChange={(e) => setR({ ...r, amount: e.target.value })} /></Field>
        <Field label="Minimum (₹)" hint="Optional floor"><input className="input" type="number" min={0} value={r.min_amount} onChange={(e) => setR({ ...r, min_amount: e.target.value })} placeholder="0" /></Field>
      </div>
      <div className="rounded-xl bg-slate-50 p-4">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">When does it apply?</div>
        <div className="grid grid-cols-2 gap-2">
          {(Object.entries(WHEN_LABEL) as [RuleWhen, string][]).map(([k, v]) => (
            <label key={k} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${r.applies_when === k ? 'border-brand-500 bg-white text-brand-700' : 'border-slate-200 bg-white'}`}>
              <input type="radio" checked={r.applies_when === k} onChange={() => setR({ ...r, applies_when: k })} />{v}
            </label>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <Field label="From zone"><select className="input" value={r.origin_zone_id} onChange={(e) => setR({ ...r, origin_zone_id: e.target.value })}><option value="">Any</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.code}</option>)}</select></Field>
          <Field label="To zone"><select className="input" value={r.dest_zone_id} onChange={(e) => setR({ ...r, dest_zone_id: e.target.value })}><option value="">Any</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.code}</option>)}</select></Field>
          <Field label="Mode"><select className="input" value={r.transport_mode} onChange={(e) => setR({ ...r, transport_mode: e.target.value })}><option value="">Any</option>{MODES.map((m) => <option key={m}>{m}</option>)}</select></Field>
        </div>
      </div>
      <Toggle checked={r.is_active} onChange={(b) => setR({ ...r, is_active: b })} label="Active" />
      <div className="rounded-xl border border-brand-100 bg-brand-50/50 p-4 text-sm">
        <b>{r.name || TARGET_LABEL[r.target]}</b>: {ruleSentence({ calc: r.calc, amount: Number(r.amount || 0), min_amount: Number(r.min_amount || 0) })} → {TARGET_LABEL[r.target]}, {WHEN_LABEL[r.applies_when].toLowerCase()}.
      </div>
    </Drawer>
  )
}

function RulesView({ data, reload }: { data: RateData; reload: () => void }) {
  const [edit, setEdit] = useState<Partial<ChargeRule> | null>(null)
  const z = (id: string | null) => (id ? data.zones.find((x) => x.id === id)?.code : null)
  return (
    <>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-slate-500">Pickup, handling, extra-mile, COD, insurance… added automatically. Add new kinds of charges here anytime.</p>
        <button className="btn-primary btn-sm" onClick={() => setEdit({})}><Plus size={16} /> Add charge</button>
      </div>
      {!data.rules.length ? (
        <Empty icon={<Receipt size={22} />} title="No extra charges yet" text="Examples: Pickup ₹150 when pickup is required; Extra-mile ₹5/kg (min ₹300) for extra-mile PINs; COD 2% of COD amount."
          action={<button className="btn-primary btn-sm" onClick={() => setEdit({})}><Plus size={16} /> Add first charge</button>} />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.rules.map((r) => (
            <button key={r.id} onClick={() => setEdit(r)} className={`group rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-brand-300 hover:shadow-md ${r.is_active ? '' : 'opacity-50'}`}>
              <div className="flex items-start justify-between">
                <div className="font-semibold">{r.name}</div>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">{TARGET_LABEL[r.target]}</span>
              </div>
              <div className="mt-1 text-lg font-bold text-brand-700">{ruleSentence(r)}</div>
              <div className="mt-2 flex flex-wrap gap-1.5 text-xs text-slate-600">
                <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">{WHEN_LABEL[r.applies_when]}</span>
                {(r.origin_zone_id || r.dest_zone_id) && <span className="rounded bg-slate-100 px-1.5 py-0.5">{z(r.origin_zone_id) ?? 'Any'} → {z(r.dest_zone_id) ?? 'Any'}</span>}
                {r.transport_mode && <span className="rounded bg-slate-100 px-1.5 py-0.5">{r.transport_mode}</span>}
                {!r.is_active && <span className="rounded bg-slate-200 px-1.5 py-0.5">Inactive</span>}
              </div>
            </button>
          ))}
        </div>
      )}
      {edit && <RuleDrawer rule={edit} zones={data.zones} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload() }} />}
    </>
  )
}

/* ─────────────── Quote calculator ─────────────── */
function QuoteView({ data, defaults }: { data: RateData; defaults: Defaults }) {
  const [t, setT] = useState({ originPin: '110074', destPin: '795001', mode: 'Surface', service: 'Standard', weight: 10, boxes: 1, pickup: false, delivery: false, cod: false, codAmount: 0, fragile: false, declared: 0 })
  const q = quote(data, { ...t, defaults })
  const c = computeCharges({ ...(Object.fromEntries(CHARGE_KEYS.map((k) => [k, 0])) as unknown as ChargeFields), gst_pct: defaults.gst, ...q.charges }, q.billWeight, false, q.minFreight)
  const row = (l: string, v: number) => v ? <div className="flex justify-between py-1"><span className="text-slate-600">{l}</span><span>{inr(v)}</span></div> : null
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-3">
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <Field label="From PIN"><input className="input font-mono text-lg" maxLength={6} value={t.originPin} onChange={(e) => setT({ ...t, originPin: e.target.value.replace(/\D/g, '') })} /></Field>
          <ArrowRight className="mb-3 text-slate-400" size={20} />
          <Field label="To PIN"><input className="input font-mono text-lg" maxLength={6} value={t.destPin} onChange={(e) => setT({ ...t, destPin: e.target.value.replace(/\D/g, '') })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Mode"><select className="input" value={t.mode} onChange={(e) => setT({ ...t, mode: e.target.value })}>{MODES.map((m) => <option key={m}>{m}</option>)}</select></Field>
          <Field label="Service"><select className="input" value={t.service} onChange={(e) => setT({ ...t, service: e.target.value })}>{SERVICES.map((m) => <option key={m}>{m}</option>)}</select></Field>
          <Field label="Chargeable weight (kg)"><input className="input" type="number" min={0} value={t.weight} onChange={(e) => setT({ ...t, weight: Number(e.target.value) })} /></Field>
          <Field label="Boxes"><input className="input" type="number" min={1} value={t.boxes} onChange={(e) => setT({ ...t, boxes: Number(e.target.value) })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3 pt-1">
          <Toggle checked={t.pickup} onChange={(b) => setT({ ...t, pickup: b })} label="Pickup required" />
          <Toggle checked={t.delivery} onChange={(b) => setT({ ...t, delivery: b })} label="Door delivery" />
          <Toggle checked={t.cod} onChange={(b) => setT({ ...t, cod: b, codAmount: b ? t.codAmount || 1000 : 0 })} label="COD" />
          <Toggle checked={t.fragile} onChange={(b) => setT({ ...t, fragile: b })} label="Fragile" />
        </div>
        {t.cod && <Field label="COD amount (₹)"><input className="input" type="number" value={t.codAmount} onChange={(e) => setT({ ...t, codAmount: Number(e.target.value) })} /></Field>}
      </div>
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="rounded-md bg-white px-2 py-1 ring-1 ring-slate-200">{q.origin?.name ?? 'No zone'}</span>
          <ArrowRight size={15} className="text-slate-400" />
          <span className="rounded-md bg-white px-2 py-1 ring-1 ring-slate-200">{q.dest?.name ?? 'No zone'}</span>
          {q.destOda && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">extra-mile: {q.destOda.name}</span>}
        </div>
        <div className="mt-2 text-xs text-slate-500">{q.card ? `Rate card: ${q.card.name}` : <span className="text-amber-700">{explainNoMatch(data, q, t.mode, t.service)}</span>} · billed at {q.billWeight} kg</div>
        <div className="mt-4 divide-y divide-slate-200 text-sm">
          <div>
            {row(`Freight (${q.billWeight} kg × ${inr(q.charges.rate_per_kg)})`, c.freight_charge)}
            {row(`Fuel ${q.charges.fuel_surcharge_pct}%`, c.fuel_surcharge)}
            {row('Docket', c.docket_charge)}{row('Pickup', c.pickup_charge)}{row('Handling', c.handling_charge)}{row('Packaging', c.packaging_charge)}
            {row('Extra-mile', c.extra_mile_charge)}{row('COD charge', c.cod_charge)}{row('Insurance', c.insurance_charge)}{row('Other', c.other_charges)}
          </div>
          <div className="pt-2">
            {row('Taxable value', c.taxable_value)}
            {row(`GST ${defaults.gst}%`, c.cgst + c.sgst + c.igst)}
          </div>
        </div>
        <div className="mt-3 flex items-end justify-between border-t-2 border-ink pt-3">
          <span className="font-semibold">Total</span><span className="text-3xl font-bold">{inr(c.total_amount)}</span>
        </div>
      </div>
    </div>
  )
}

/* ─────────────── Wrapper ─────────────── */
export type PricingTab = 'zones' | 'cards' | 'rules' | 'quote'
export default function PricingSettings({ tab, setTab, defaults }: { tab: PricingTab; setTab: (t: PricingTab) => void; defaults: Defaults }) {
  const { tp } = useNetwork()
  const [data, setData] = useState<RateData | null>(null)
  const reload = () => loadRates(true, tp).then(setData)
  useEffect(() => { setData(null); reload() }, [tp]) // eslint-disable-line react-hooks/exhaustive-deps
  const tabs = useMemo(() => [
    { k: 'zones' as const, l: 'Zones', n: data?.zones.length, icon: Map },
    { k: 'cards' as const, l: 'Rate cards', n: data?.cards.length, icon: Route },
    { k: 'rules' as const, l: 'Extra charges', n: data?.rules.length, icon: Receipt },
    { k: 'quote' as const, l: 'Price calculator', icon: Calculator },
  ], [data])
  if (!data) return <div className="p-10 text-center text-sm text-slate-400">Loading pricing…</div>
  return (
    <div className="space-y-5">
      <div className={`flex flex-wrap items-center gap-2 rounded-xl px-4 py-3 text-sm ${tp ? 'bg-indigo-50 text-indigo-900 ring-1 ring-indigo-200' : 'bg-brand-50 text-brand-900 ring-1 ring-brand-100'}`}>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold text-white ${tp ? 'bg-indigo-600' : 'bg-brand-600'}`}>{tp ? 'Third party' : 'Mateng'}</span>
        {tp ? 'Pricing for third-party bookings (India Post etc.). Your own-network zones and rates are kept separately.'
          : 'Pricing for your own network. Switch to Third party at the top to set India Post / carrier pricing.'}
      </div>
      <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0"><div className="inline-flex gap-1 rounded-xl bg-slate-100 p-1">
        {tabs.map(({ k, l, n, icon: I }) => (
          <button key={k} onClick={() => setTab(k)}
            className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition ${tab === k ? 'bg-white text-ink shadow-sm' : 'text-slate-600 hover:text-ink'}`}>
            <I size={17} />{l}{n !== undefined && <span className={`rounded-full px-1.5 text-xs ${tab === k ? 'bg-brand-100 text-brand-700' : 'bg-slate-200'}`}>{n}</span>}
          </button>
        ))}
      </div></div>
      {tab === 'zones' && <ZonesView data={data} reload={reload} />}
      {tab === 'cards' && <CardsView data={data} defaults={defaults} reload={reload} />}
      {tab === 'rules' && <RulesView data={data} reload={reload} />}
      {tab === 'quote' && <QuoteView data={data} defaults={defaults} />}
    </div>
  )
}