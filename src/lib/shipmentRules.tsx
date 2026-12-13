// /home/claude/cargoflow/src/lib/shipmentRules.ts
// Who may change a booking's status, and what its payment state is. Mirrors migration 012
// (a bag that has Arrived at Warehouse releases its bookings; migration 011 used "Received").
import { STATUSES } from './types'

/** The last bag status: the bag has reached the destination warehouse and releases its bookings. */
export const BAG_ARRIVED = 'Arrived at Warehouse'
/** Bag statuses that mean "reached the destination warehouse". */
export const BAG_RELEASED = [BAG_ARRIVED]
/** Statuses a booking may take before it is put in a bag. */
export const PRE_BAG_STATUSES = ['Picked Up', 'On Hold', 'Cancelled'] as const
/** Third-party bookings: handed over to the carrier, which tracks it from here. */
export const TP_BOOKED = 'Booked with Carrier'
export const CLOSED_STATUSES = ['Delivered', 'Cancelled', 'RTO']

export type StatusGate =
  | { kind: 'free'; allowed: readonly string[] }
  | { kind: 'prebag'; allowed: readonly string[]; reason: string }
  | { kind: 'bag'; allowed: readonly string[]; reason: string; bagCode: string; bagStatus: string }

export function statusGate(s: { bag_id: string | null; bags?: { bag_code: string; status: string } | null; is_third_party?: boolean; third_party_awb?: string | null }): StatusGate {
  // Third-party bookings: our part ends when it is booked with the carrier (tracking ID in → "Booked with Carrier").
  // After that the carrier tracks it on its own site; we can only hold or cancel it (migration 026).
  if (s.is_third_party && !s.bag_id) {
    return s.third_party_awb
      ? { kind: 'free', allowed: [TP_BOOKED, 'On Hold', 'Cancelled'] }
      : { kind: 'prebag', allowed: ['Booked', 'On Hold', 'Cancelled'], reason: 'Not booked with the carrier yet. Add the carrier tracking ID to mark it Booked with Carrier.' }
  }
  if (!s.bag_id) {
    return { kind: 'prebag', allowed: PRE_BAG_STATUSES, reason: 'Not in a bag yet. Only Picked Up, On Hold or Cancelled until it is bagged.' }
  }
  const b = s.bags
  if (!b) return { kind: 'bag', allowed: [], bagCode: '', bagStatus: '', reason: 'Checking the bag…' }
  if (!BAG_RELEASED.includes(b.status)) {
    return { kind: 'bag', allowed: [], bagCode: b.bag_code, bagStatus: b.status,
      reason: `Moves with bag ${b.bag_code} (${b.status}). Update the bag until it has ${BAG_ARRIVED}.` }
  }
  return { kind: 'free', allowed: STATUSES }
}

export type PayState = 'paid' | 'partly' | 'due' | 'unpriced' | 'none'
export interface PayInfo { state: PayState; total: number; paid: number; balance: number; estimate: boolean }

export function payInfo(s: {
  status: string; total_amount: number; invoice_finalized: boolean; paid_amount?: number; payments?: { amount: number }[]
}): PayInfo {
  const total = Number(s.total_amount) || 0
  const paid = s.paid_amount != null ? Number(s.paid_amount) : (s.payments ?? []).reduce((a, p) => a + Number(p.amount), 0)
  const balance = Math.max(0, Math.round((total - paid) * 100) / 100)
  const estimate = !s.invoice_finalized
  let state: PayState
  if (s.status === 'Cancelled') state = 'none'
  else if (total <= 0) state = 'unpriced'
  else if (balance <= 0) state = 'paid'
  else if (paid > 0) state = 'partly'
  else state = 'due'
  return { state, total, paid, balance, estimate }
}

export const PAY_LABEL: Record<PayState, string> = { paid: 'Paid', partly: 'Part paid', due: 'Due', unpriced: 'To be priced', none: '—' }
export const PAY_STYLE: Record<PayState, string> = {
  paid: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  partly: 'bg-amber-50 text-amber-800 ring-amber-200',
  due: 'bg-rose-50 text-rose-700 ring-rose-200',
  unpriced: 'bg-slate-50 text-slate-500 ring-slate-200',
  none: 'bg-slate-50 text-slate-400 ring-slate-200',
}