// /home/claude/cargoflow/src/components/WeighModal.tsx
import { Ic } from './icons'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { chargeableWeight, computeCharges, inr, r2, volumetric } from '../lib/charges'
import { useAuth } from '../context/AuthContext'
import { quote, useRates } from '../lib/rates'
import { CHARGE_KEYS, PAYMENT_MODES, type ChargeFields, type CompanySettings, type Shipment } from '../lib/types'

type Extra = Pick<ChargeFields, 'fuel_surcharge_pct' | 'docket_charge' | 'pickup_charge' | 'handling_charge' | 'packaging_charge' | 'extra_mile_charge' | 'cod_charge' | 'insurance_charge' | 'other_charges' | 'discount'>

/** Weigh, price (auto from the rate card) and finalize the invoice value straight from the table. */
export default function WeighModal({ s, onClose, onSaved }: { s: Shipment; onClose: () => void; onSaved: () => void }) {
  const { hasJob } = useAuth()
  const rates = useRates()
  const [settings, setSettings] = useState<CompanySettings | null>(null)
  const [actual, setActual] = useState(Number(s.actual_weight))
  const [dims, setDims] = useState({ l: 0, b: 0, h: 0 })
  const [cwOverride, setCwOverride] = useState<number | null>(s.chargeable_weight_manual ? Number(s.chargeable_weight) : null)
  const [rate, setRate] = useState(Number(s.rate_per_kg))
  const [extra, setExtra] = useState<Extra>({
    fuel_surcharge_pct: Number(s.fuel_surcharge_pct), docket_charge: Number(s.docket_charge), pickup_charge: Number(s.pickup_charge),
    handling_charge: Number(s.handling_charge), packaging_charge: Number(s.packaging_charge ?? 0), extra_mile_charge: Number(s.extra_mile_charge), cod_charge: Number(s.cod_charge),
    insurance_charge: Number(s.insurance_charge), other_charges: Number(s.other_charges), discount: Number(s.discount),
  })
  const [minFreight, setMinFreight] = useState(Number(s.freight_charge) > r2(Number(s.rate_per_kg) * Number(s.chargeable_weight)) ? Number(s.freight_charge) : 0)
  const [auto, setAuto] = useState(!s.invoice_finalized)
  const [payMode, setPayMode] = useState(s.payment_mode)
  const [complete, setComplete] = useState(true)
  const [finalValue, setFinalValue] = useState<number | null>(null)
  const [finalize, setFinalize] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { supabase.from('company_settings').select('*').eq('id', 1).single().then(({ data }) => setSettings(data as CompanySettings)) }, [])

  const divisor = s.transport_mode === 'Air' ? settings?.vol_divisor_air ?? 5000 : settings?.vol_divisor_surface ?? 4000
  const vol = volumetric({ length_cm: dims.l, breadth_cm: dims.b, height_cm: dims.h }, divisor)
  const volTotal = vol || Number(s.volumetric_weight)
  const autoCw = chargeableWeight(actual, volTotal)
  const cw = cwOverride ?? autoCw

  const q = useMemo(() => (rates && auto && settings ? quote(rates, {
    originPin: s.sender_pincode, originState: s.sender_state,
    destPin: s.shipping_pincode || s.receiver_pincode, destState: s.shipping_state || s.receiver_state,
    mode: s.transport_mode, service: s.service_type, weight: cw, boxes: s.pieces,
    pickup: s.pickup_required, delivery: s.delivery_required, cod: payMode === 'COD', codAmount: Number(s.cod_amount),
    fragile: s.is_fragile, declared: Number(s.declared_value),
    defaults: { docket: Number(settings.default_docket_charge ?? 0), fuel: Number(settings.default_fuel_pct ?? 0) },
  }) : null), [rates, auto, settings, s, cw, payMode])

  useEffect(() => {
    if (!q) return
    setRate(q.charges.rate_per_kg); setMinFreight(q.minFreight)
    setExtra((e) => ({ ...e, ...q.charges }))
  }, [q])

  const billW = q ? q.billWeight : cw
  const intra = !!s.billing_state && s.billing_state === (settings?.state || s.sender_state)
  const base = useMemo(() => computeCharges({ ...(Object.fromEntries(CHARGE_KEYS.map((k) => [k, s[k]])) as unknown as ChargeFields), rate_per_kg: rate, ...extra }, billW, intra, minFreight),
    [s, rate, extra, billW, intra, minFreight])
  // A typed final value is reached by adjusting "other charges" before tax, so GST stays correct.
  const calc = useMemo(() => {
    if (finalValue === null || finalValue === base.total_amount) return base
    const adj = r2(finalValue / (1 + Number(base.gst_pct) / 100) - base.taxable_value)
    return { ...computeCharges({ ...base, other_charges: r2(base.other_charges + adj) }, billW, intra, minFreight), total_amount: finalValue }
  }, [base, finalValue, billW, intra, minFreight])
  const locked = s.invoice_finalized

  async function unfinalize() {
    if (!confirm(`Un-finalize invoice ${s.invoice_number}? Its value can then be changed.`)) return
    const { error } = await supabase.from('shipments').update({ invoice_finalized: false }).eq('id', s.id)
    if (error) setError(error.message); else onSaved()
  }

  async function save() {
    setBusy(true); setError('')
    // Only real shipment columns (rows from the table also carry joined bags/payments).
    const patch: Record<string, unknown> = {
      actual_weight: actual, volumetric_weight: volTotal, chargeable_weight: billW, chargeable_weight_manual: cwOverride !== null,
      payment_mode: payMode, ...Object.fromEntries(CHARGE_KEYS.map((k) => [k, calc[k]])),
    }
    if (complete) patch.needs_review = false
    if (finalize) { patch.invoice_finalized = true; patch.needs_review = false } // a final invoice never "needs details"
    const { error } = await supabase.from('shipments').update(patch).eq('id', s.id)
    if (!error && s.pieces === 1) {
      await supabase.from('parcels').update({
        actual_weight: actual, ...(vol ? { length_cm: dims.l, breadth_cm: dims.b, height_cm: dims.h, volumetric_weight: vol } : {}),
      }).eq('shipment_id', s.id)
    }
    setBusy(false)
    if (error) return setError(error.message)
    onSaved()
  }

  const num = (v: number, set: (n: number) => void, label: string, manual = true) => (
    <label className="block"><span className="label">{label}</span>
      <input className="input" type="number" min={0} step="0.01" value={v || ''} onChange={(e) => { set(Number(e.target.value)); if (manual) setAuto(false) }} /></label>
  )
  const ex = (k: keyof Extra, label: string) => num(extra[k], (n) => setExtra({ ...extra, [k]: n }), label, k !== 'discount')

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-auto bg-slate-900/40 p-4" onClick={onClose}>
      <div className="card my-auto w-full max-w-xl space-y-4 p-6" onClick={(e) => e.stopPropagation()}>
        <div>
          <h3 className="text-lg font-semibold">{locked ? 'Invoice finalized' : 'Weigh & finalize invoice'}</h3>
          <p className="text-sm text-slate-500">AWB {s.awb_number} · {s.sender_pincode} → {s.shipping_pincode || s.receiver_pincode} · {s.pieces} box(es) · {s.product_description}</p>
        </div>
        {locked ? (
          <div className="space-y-3">
            <div className="flex justify-between rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
              <span>{s.chargeable_weight} kg · Taxable {inr(s.taxable_value)} · GST {inr(Number(s.cgst) + Number(s.sgst) + Number(s.igst))}</span>
              <b>{inr(s.total_amount)}</b>
            </div>
            <div className="flex justify-end gap-2">
              {hasJob('accounts') && <button className="btn-ghost text-red-600" onClick={unfinalize}>Un-finalize</button>}
              <a className="btn-primary" href={`/shipments/${s.id}/invoice`} target="_blank" rel="noreferrer"><Ic.Print /> Print invoice</a>
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
          </div>
        ) : (<>
          <div className="grid grid-cols-2 gap-3">
            {num(actual, setActual, `Actual weight (kg) · est. ${s.actual_weight}`, false)}
            <label className="block"><span className="label">Chargeable weight (kg)</span>
              <input className={`input ${cwOverride !== null ? 'border-amber-400 bg-amber-50' : ''}`} type="number" min={0} step="0.01" value={cw}
                onChange={(e) => setCwOverride(e.target.value === '' ? null : Number(e.target.value))} />
              {cwOverride !== null && <button type="button" className="text-xs text-brand-600" onClick={() => setCwOverride(null)}><Ic.Reset /> auto ({autoCw})</button>}
            </label>
            <div className="col-span-2 grid grid-cols-3 gap-2">
              {num(dims.l, (n) => setDims({ ...dims, l: n }), 'L (cm)', false)}
              {num(dims.b, (n) => setDims({ ...dims, b: n }), 'B (cm)', false)}
              {num(dims.h, (n) => setDims({ ...dims, h: n }), 'H (cm)', false)}
            </div>
          </div>

          <div className={`rounded-lg border p-3 text-sm ${auto ? 'border-brand-200 bg-brand-50/50' : 'border-slate-200'}`}>
            <label className="flex items-center gap-2 font-medium">
              <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Auto-price from rate card
            </label>
            {q && (
              <div className="mt-1 text-xs text-slate-600">
                {q.origin?.name ?? 'no zone'} → {q.dest?.name ?? 'no zone'}{q.destOda ? ' (extra-mile)' : ''} · {q.card ? q.lines.join(' · ') : <span className="text-amber-700">no rate card matched — set one up in Business Settings</span>}
                {q.billWeight > cw && <div>Billed at minimum {q.billWeight} kg</div>}
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3">
            {num(rate, setRate, 'Rate / kg (₹)')}
            {ex('fuel_surcharge_pct', 'Fuel %')}
            <label className="block"><span className="label">Payment mode</span>
              <select className="input" value={payMode} onChange={(e) => setPayMode(e.target.value)}>{PAYMENT_MODES.map((m) => <option key={m}>{m}</option>)}</select></label>
            {ex('docket_charge', 'Docket')}
            {ex('pickup_charge', s.pickup_required ? 'Pickup' : 'Pickup (not req.)')}
            {ex('handling_charge', 'Handling')}
            {ex('packaging_charge', 'Packaging')}
            {ex('extra_mile_charge', 'Extra-mile')}
            {ex('cod_charge', 'COD charge')}
            {ex('insurance_charge', 'Insurance')}
            {ex('other_charges', 'Other')}
            {ex('discount', 'Discount')}
          </div>

          <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm">
            <div className="flex justify-between"><span>Estimated at booking</span><span>{Number(s.total_amount) > 0 ? inr(s.total_amount) : '—'}</span></div>
            <div className="flex justify-between gap-3"><span>Freight {inr(base.freight_charge)} · taxable {inr(base.taxable_value)} · GST {inr(base.cgst + base.sgst + base.igst)}</span><b>{inr(base.total_amount)}</b></div>
            <label className="flex items-center justify-between gap-3 border-t pt-2 font-semibold">
              <span>Final invoice value (₹, incl. GST)</span>
              <input className={`input w-36 text-right font-bold ${finalValue !== null ? 'border-amber-400 bg-amber-50' : ''}`} type="number" min={0} step="1"
                value={finalValue ?? base.total_amount} onChange={(e) => setFinalValue(e.target.value === '' ? null : Number(e.target.value))} />
            </label>
            {finalValue !== null && finalValue !== base.total_amount && (
              <p className="text-xs text-amber-800">Difference of {inr(finalValue - base.total_amount)} goes into “other charges” before GST. <button className="underline" onClick={() => setFinalValue(null)}>Reset</button></p>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={finalize} onChange={(e) => setFinalize(e.target.checked)} /> Finalize invoice value (locks charges, enables invoice printing{s.needs_review ? ', clears “needs details”' : ''})
          </label>
          {s.needs_review && !finalize && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={complete} onChange={(e) => setComplete(e.target.checked)} /> Mark details complete</label>}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button className="btn-ghost" onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={busy || !(actual > 0)} onClick={save}>{busy ? 'Saving…' : finalize ? 'Save & finalize' : 'Save estimate'}</button>
          </div>
        </>)}
      </div>
    </div>
  )
}