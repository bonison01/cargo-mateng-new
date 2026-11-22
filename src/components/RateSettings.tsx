// /home/claude/cargoflow/src/components/RateSettings.tsx
import { Ic } from './icons'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { inr } from '../lib/charges'
import { MODES, SERVICES } from '../lib/types'
import {
  CALC_LABEL, TARGET_LABEL, WHEN_LABEL, loadRates, quote,
  type ChargeRule, type RateCard, type RateData, type Zone,
} from '../lib/rates'

type ColType = 'text' | 'number' | 'bool' | 'list' | 'select'
interface Col { key: string; label: string; type: ColType; options?: { value: string; label: string }[]; width?: string; placeholder?: string }
type Rec = Record<string, unknown> & { id?: string }

/** Small inline-editable table used for zones, rate cards and charge rules. */
function CrudTable({ table, cols, rows, blank, onChange, display }: {
  table: string; cols: Col[]; rows: Rec[]; blank: Rec; onChange: () => void; display?: (r: Rec, c: Col) => React.ReactNode
}) {
  const [draft, setDraft] = useState<Rec | null>(null)
  const [error, setError] = useState('')

  async function save() {
    if (!draft) return
    const { id, ...rest } = draft
    const row = Object.fromEntries(cols.map((c) => {
      const v = rest[c.key]
      if (c.type === 'list') return [c.key, String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean)]
      if (c.type === 'number') return [c.key, v === '' || v == null ? (c.key.match(/docket|fuel/) ? null : 0) : Number(v)]
      if (c.type === 'select' || c.type === 'text') return [c.key, v === '' ? null : v]
      return [c.key, v]
    }))
    const { error } = id ? await supabase.from(table).update(row).eq('id', id) : await supabase.from(table).insert(row)
    if (error) return setError(error.message)
    setDraft(null); setError(''); onChange()
  }
  async function remove(r: Rec) {
    if (!confirm('Delete this row?')) return
    const { error } = await supabase.from(table).delete().eq('id', r.id!)
    if (error) setError(error.message); else onChange()
  }
  // List fields are arrays when saved but plain text while being edited.
  const val = (r: Rec, c: Col) => {
    const v = r[c.key]
    if (Array.isArray(v)) return v.join(', ')
    return v == null ? '' : String(v)
  }

  const editorCells = () => (
    <>
      {cols.map((c) => (
        <td key={c.key} className="td">
          {c.type === 'bool' ? <input type="checkbox" checked={!!draft![c.key]} onChange={(e) => setDraft({ ...draft!, [c.key]: e.target.checked })} />
            : c.type === 'select' ? (
              <select className="input py-1" value={(draft![c.key] as string) ?? ''} onChange={(e) => setDraft({ ...draft!, [c.key]: e.target.value })}>
                {c.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>)
            : <input className="input py-1" type={c.type === 'number' ? 'number' : 'text'} step="any" placeholder={c.placeholder}
                value={val(draft!, c)} onChange={(e) => setDraft({ ...draft!, [c.key]: e.target.value })} />}
        </td>
      ))}
      <td className="td whitespace-nowrap text-right">
        <button type="button" className="btn-primary btn-sm" onClick={save}>Save</button>{' '}
        <button type="button" className="btn-ghost btn-sm" onClick={() => setDraft(null)}>✕</button>
      </td>
    </>
  )

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-slate-50"><tr>{cols.map((c) => <th key={c.key} className="th" style={{ width: c.width }}>{c.label}</th>)}<th className="th" /></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => draft && draft.id === r.id ? <tr key={r.id as string} className="bg-brand-50/50">{editorCells()}</tr> : (
              <tr key={r.id as string} className="hover:bg-slate-50">
                {cols.map((c) => <td key={c.key} className="td">{display ? display(r, c) ?? val(r, c) : c.type === 'bool' ? (r[c.key] ? '✓' : '') : val(r, c) || <span className="text-slate-300">any</span>}</td>)}
                <td className="td whitespace-nowrap text-right">
                  <button type="button" className="btn-ghost btn-sm" onClick={() => setDraft({ ...r, ...Object.fromEntries(cols.filter((c) => c.type === 'list').map((c) => [c.key, val(r, c)])) })}>Edit</button>{' '}
                  <button type="button" className="text-xs text-red-500" onClick={() => remove(r)}>Delete</button>
                </td>
              </tr>
            ))}
            {draft && !draft.id && <tr className="bg-brand-50/50">{editorCells()}</tr>}
            {!rows.length && !draft && <tr><td colSpan={cols.length + 1} className="p-4 text-center text-slate-400">Nothing yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!draft && <button type="button" className="btn-ghost btn-sm" onClick={() => setDraft({ ...blank })}><Ic.Plus /> Add</button>}
    </div>
  )
}

export default function RateSettings({ defaults }: { defaults: { docket: number; fuel: number } }) {
  const [data, setData] = useState<RateData | null>(null)
  const [tab, setTab] = useState<'zones' | 'cards' | 'rules' | 'test'>('zones')
  const [t, setT] = useState({ originPin: '110074', destPin: '795001', mode: 'Surface', service: 'Standard', weight: 5, boxes: 1, pickup: false, cod: false, codAmount: 0, declared: 0 })

  const reload = () => loadRates(true).then(setData)
  useEffect(() => { reload() }, [])
  if (!data) return null

  const zoneOpts = [{ value: '', label: 'Any' }, ...data.zones.map((z) => ({ value: z.id, label: `${z.code} · ${z.name}${z.is_oda ? ' (extra-mile)' : ''}` }))]
  const zoneName = (id: unknown) => (id ? data.zones.find((z) => z.id === id)?.code ?? '?' : null)
  const opt = (xs: readonly string[]) => [{ value: '', label: 'Any' }, ...xs.map((x) => ({ value: x, label: x }))]
  const q = quote(data, { ...t, delivery: true, fragile: false, defaults })

  return (
    <section className="card p-5">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Charges & rate card (zone-wise by PIN)</h2>
        <div className="flex gap-1">
          {([['zones', `Zones (${data.zones.length})`], ['cards', `Rate cards (${data.cards.length})`], ['rules', `Extra charges (${data.rules.length})`], ['test', 'Test a quote']] as const).map(([k, l]) => (
            <button type="button" key={k} className={`btn btn-sm ${tab === k ? 'bg-ink text-white' : 'btn-ghost'}`} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
      </div>
      <p className="mb-4 text-xs text-slate-500">
        Bookings are priced automatically: the PIN codes pick the zones, the most specific rate card sets ₹/kg, minimums, docket and fuel, and extra-charge rules add pickup, handling, extra-mile, COD and so on.
        Staff can still override any amount on a booking.
      </p>

      {tab === 'zones' && (
        <CrudTable table="zones" rows={data.zones as unknown as Rec[]} onChange={reload}
          blank={{ code: '', name: '', pin_prefixes: '', states: '', is_oda: false, sort_order: data.zones.length }}
          cols={[
            { key: 'code', label: 'Code', type: 'text', width: '90px', placeholder: 'DEL' },
            { key: 'name', label: 'Name', type: 'text', placeholder: 'Delhi NCR' },
            { key: 'pin_prefixes', label: 'PIN prefixes (comma separated)', type: 'list', placeholder: '11, 1220, 201301' },
            { key: 'states', label: 'States (fallback)', type: 'list', placeholder: 'Delhi, Haryana' },
            { key: 'is_oda', label: 'Extra-mile zone', type: 'bool', width: '90px' },
            { key: 'sort_order', label: 'Order', type: 'number', width: '70px' },
          ]} />
      )}

      {tab === 'cards' && (
        <CrudTable table="rate_cards" rows={data.cards as unknown as Rec[]} onChange={reload}
          blank={{ name: '', origin_zone_id: '', dest_zone_id: '', transport_mode: '', service_type: '', rate_per_kg: 0, min_weight: 0, min_freight: 0, docket_charge: '', fuel_pct: '', is_active: true }}
          display={(r, c) => (c.key.endsWith('zone_id') ? zoneName(r[c.key]) : c.key === 'rate_per_kg' || c.key === 'min_freight' ? inr(Number(r[c.key])) : undefined)}
          cols={[
            { key: 'name', label: 'Name', type: 'text', placeholder: 'Delhi → NE surface' },
            { key: 'origin_zone_id', label: 'From zone', type: 'select', options: zoneOpts },
            { key: 'dest_zone_id', label: 'To zone', type: 'select', options: zoneOpts },
            { key: 'transport_mode', label: 'Mode', type: 'select', options: opt(MODES) },
            { key: 'service_type', label: 'Service', type: 'select', options: opt(SERVICES) },
            { key: 'rate_per_kg', label: '₹ / kg', type: 'number', width: '90px' },
            { key: 'min_weight', label: 'Min kg', type: 'number', width: '80px' },
            { key: 'min_freight', label: 'Min freight', type: 'number', width: '100px' },
            { key: 'docket_charge', label: 'Docket', type: 'number', width: '90px', placeholder: `${defaults.docket}` },
            { key: 'fuel_pct', label: 'Fuel %', type: 'number', width: '80px', placeholder: `${defaults.fuel}` },
            { key: 'is_active', label: 'Active', type: 'bool', width: '60px' },
          ]} />
      )}

      {tab === 'rules' && (
        <CrudTable table="charge_rules" rows={data.rules as unknown as Rec[]} onChange={reload}
          blank={{ name: '', target: 'handling_charge', calc: 'fixed', amount: 0, min_amount: 0, applies_when: 'always', origin_zone_id: '', dest_zone_id: '', transport_mode: '', is_active: true }}
          display={(r, c) => (c.key.endsWith('zone_id') ? zoneName(r[c.key])
            : c.key === 'target' ? TARGET_LABEL[r.target as ChargeRule['target']]
            : c.key === 'calc' ? CALC_LABEL[r.calc as ChargeRule['calc']]
            : c.key === 'applies_when' ? WHEN_LABEL[r.applies_when as ChargeRule['applies_when']] : undefined)}
          cols={[
            { key: 'name', label: 'Name', type: 'text', placeholder: 'Pickup charge' },
            { key: 'target', label: 'Goes into', type: 'select', options: Object.entries(TARGET_LABEL).map(([value, label]) => ({ value, label })) },
            { key: 'calc', label: 'Calculated as', type: 'select', options: Object.entries(CALC_LABEL).map(([value, label]) => ({ value, label })) },
            { key: 'amount', label: 'Amount / %', type: 'number', width: '90px' },
            { key: 'min_amount', label: 'Minimum ₹', type: 'number', width: '90px' },
            { key: 'applies_when', label: 'When', type: 'select', options: Object.entries(WHEN_LABEL).map(([value, label]) => ({ value, label })) },
            { key: 'origin_zone_id', label: 'From zone', type: 'select', options: zoneOpts },
            { key: 'dest_zone_id', label: 'To zone', type: 'select', options: zoneOpts },
            { key: 'transport_mode', label: 'Mode', type: 'select', options: opt(MODES) },
            { key: 'is_active', label: 'Active', type: 'bool', width: '60px' },
          ]} />
      )}

      {tab === 'test' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="label">Origin PIN</span><input className="input" value={t.originPin} onChange={(e) => setT({ ...t, originPin: e.target.value })} /></label>
            <label className="block"><span className="label">Destination PIN</span><input className="input" value={t.destPin} onChange={(e) => setT({ ...t, destPin: e.target.value })} /></label>
            <label className="block"><span className="label">Mode</span><select className="input" value={t.mode} onChange={(e) => setT({ ...t, mode: e.target.value })}>{MODES.map((m) => <option key={m}>{m}</option>)}</select></label>
            <label className="block"><span className="label">Service</span><select className="input" value={t.service} onChange={(e) => setT({ ...t, service: e.target.value })}>{SERVICES.map((m) => <option key={m}>{m}</option>)}</select></label>
            <label className="block"><span className="label">Chargeable kg</span><input className="input" type="number" value={t.weight} onChange={(e) => setT({ ...t, weight: Number(e.target.value) })} /></label>
            <label className="block"><span className="label">Boxes</span><input className="input" type="number" value={t.boxes} onChange={(e) => setT({ ...t, boxes: Number(e.target.value) })} /></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={t.pickup} onChange={(e) => setT({ ...t, pickup: e.target.checked })} /> Pickup</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={t.cod} onChange={(e) => setT({ ...t, cod: e.target.checked, codAmount: e.target.checked ? t.codAmount || 1000 : 0 })} /> COD {t.cod && `₹${t.codAmount}`}</label>
          </div>
          <div className="space-y-1 rounded-lg bg-slate-50 p-4 text-sm">
            <div>Zones: <b>{q.origin?.name ?? 'no zone'}</b> → <b>{q.dest?.name ?? 'no zone'}</b>{q.destOda && <span className="text-amber-700"> · extra-mile ({q.destOda.name})</span>}</div>
            <div>Card: <b>{q.card?.name ?? 'none matched'}</b> · bill weight {q.billWeight} kg</div>
            <div>Freight: <b>{inr(Math.max(q.charges.rate_per_kg * q.billWeight, q.minFreight))}</b> · fuel {q.charges.fuel_surcharge_pct}% · docket {inr(q.charges.docket_charge)}</div>
            {q.lines.slice(q.card ? 1 : 0).map((l) => <div key={l} className="text-slate-600">+ {l}</div>)}
            {!q.card && <p className="text-amber-700">No rate card matches. Add a catch-all card (From: Any, To: Any).</p>}
          </div>
        </div>
      )}
    </section>
  )
}

export type { Zone, RateCard }