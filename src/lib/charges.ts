// /home/claude/cargoflow/src/lib/charges.ts
import type { ChargeFields, Parcel } from './types'

export const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100
const r3 = (n: number) => Math.round((Number(n) || 0) * 1000) / 1000

/** L×B×H (cm) ÷ divisor → kg */
export function volumetric(p: Pick<Parcel, 'length_cm' | 'breadth_cm' | 'height_cm'>, divisor: number) {
  if (!divisor) return 0
  return r3((Number(p.length_cm) * Number(p.breadth_cm) * Number(p.height_cm)) / divisor)
}

/** Chargeable weight = higher of actual / volumetric, rounded up to the next 0.5 kg */
/** Higher of actual and volumetric weight, rounded UP to the next whole kg (3.1 → 4, 3.9 → 4, 4 → 4). */
export function chargeableWeight(actual: number, vol: number) {
  const w = Math.max(Number(actual) || 0, Number(vol) || 0)
  return w <= 0 ? 0 : Math.ceil(Math.round(w * 1000) / 1000)
}

export function computeCharges(
  c: ChargeFields,
  chargeable: number,
  intraState: boolean,
  minFreight = 0,
): ChargeFields {
  const freight = Math.max(r2(c.rate_per_kg * chargeable), Number(minFreight) || 0)
  const fuel = r2((freight * c.fuel_surcharge_pct) / 100)
  const taxable = r2(
    freight + fuel + +c.docket_charge + +c.pickup_charge + +c.cod_charge + +c.handling_charge + +(c.packaging_charge ?? 0) +
    +c.extra_mile_charge + +c.insurance_charge + +c.other_charges + +(c.carrier_cost ?? 0) - +c.discount, // carrier: third-party bookings
  )
  const tax = r2((taxable * c.gst_pct) / 100)
  const cgst = intraState ? r2(tax / 2) : 0
  const sgst = intraState ? r2(tax - cgst) : 0
  const igst = intraState ? 0 : tax
  return {
    ...c,
    carrier_cost: +(c.carrier_cost ?? 0),
    freight_charge: freight,
    fuel_surcharge: fuel,
    taxable_value: taxable,
    cgst, sgst, igst,
    total_amount: Math.round(taxable + cgst + sgst + igst),
  }
}

export const inr = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(n) || 0)

export const fmtDate = (d?: string | null) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'

export const fmtDateTime = (d?: string | null) =>
  d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function below1000(n: number): string {
  const h = Math.floor(n / 100), rest = n % 100
  const t = rest < 20 ? ONES[rest] : `${TENS[Math.floor(rest / 10)]} ${ONES[rest % 10]}`.trim()
  return [h ? `${ONES[h]} Hundred` : '', t].filter(Boolean).join(' ')
}

/** Indian numbering: 1,23,45,678 → "One Crore Twenty Three Lakh ..." */
export function amountInWords(amount: number): string {
  let n = Math.round(Number(amount) || 0)
  if (n === 0) return 'Rupees Zero Only'
  const parts: string[] = []
  const crore = Math.floor(n / 1e7); n %= 1e7
  const lakh = Math.floor(n / 1e5); n %= 1e5
  const thousand = Math.floor(n / 1e3); n %= 1e3
  if (crore) parts.push(`${below1000(crore)} Crore`)
  if (lakh) parts.push(`${below1000(lakh)} Lakh`)
  if (thousand) parts.push(`${below1000(thousand)} Thousand`)
  if (n) parts.push(below1000(n))
  return `Rupees ${parts.join(' ')} Only`
}