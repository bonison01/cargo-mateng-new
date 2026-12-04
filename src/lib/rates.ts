// /home/claude/cargoflow/src/lib/rates.ts
// Zone-wise pricing: PIN → zone, best-matching rate card, plus automatic extra-charge rules.
import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { ChargeFields } from './types'

export interface Zone { id: string; code: string; name: string; pin_prefixes: string[]; states: string[]; is_oda: boolean; sort_order: number }
export interface RateCard {
  id: string; name: string | null; origin_zone_id: string | null; dest_zone_id: string | null
  transport_mode: string | null; service_type: string | null
  rate_per_kg: number; min_weight: number; min_freight: number
  docket_charge: number | null; fuel_pct: number | null; is_active: boolean
  both_directions?: boolean
}
export type RuleTarget = 'pickup_charge' | 'handling_charge' | 'packaging_charge' | 'extra_mile_charge' | 'cod_charge' | 'insurance_charge' | 'other_charges' | 'docket_charge'
export type RuleCalc = 'fixed' | 'per_kg' | 'per_box' | 'pct_freight' | 'pct_declared' | 'pct_cod'
export type RuleWhen = 'always' | 'pickup' | 'delivery' | 'cod' | 'fragile' | 'dest_oda' | 'origin_oda'
export interface ChargeRule {
  id: string; name: string; target: RuleTarget; calc: RuleCalc; amount: number; min_amount: number
  applies_when: RuleWhen; origin_zone_id: string | null; dest_zone_id: string | null; transport_mode: string | null; is_active: boolean
}
export interface RateData { zones: Zone[]; cards: RateCard[]; rules: ChargeRule[] }

export const TARGET_LABEL: Record<RuleTarget, string> = {
  pickup_charge: 'Pickup', handling_charge: 'Handling', packaging_charge: 'Packaging', extra_mile_charge: 'Extra-mile delivery', cod_charge: 'COD charge',
  insurance_charge: 'Insurance / FOV', other_charges: 'Other', docket_charge: 'Docket (extra)',
}
export const CALC_LABEL: Record<RuleCalc, string> = {
  fixed: '₹ fixed', per_kg: '₹ per kg', per_box: '₹ per box', pct_freight: '% of freight', pct_declared: '% of declared value', pct_cod: '% of COD amount',
}
export const WHEN_LABEL: Record<RuleWhen, string> = {
  always: 'Always', pickup: 'Pickup required', delivery: 'Door delivery required', cod: 'COD bookings', fragile: 'Fragile',
  dest_oda: 'Destination is extra-mile zone', origin_oda: 'Origin is extra-mile zone',
}

/** Longest matching PIN prefix wins; otherwise the first zone listing the state. */
export function zoneForPin(zones: Zone[], pin: string, state?: string): Zone | null {
  let best: Zone | null = null, len = 0
  for (const z of zones) for (const p of z.pin_prefixes ?? []) {
    if (p && pin.startsWith(p) && p.length > len) { best = z; len = p.length }
  }
  if (best) return best
  if (state) return zones.find((z) => (z.states ?? []).includes(state)) ?? null
  return null
}

export interface QuoteInput {
  originPin: string; originState?: string; destPin: string; destState?: string
  mode: string; service: string; weight: number; boxes: number
  pickup: boolean; delivery: boolean; cod: boolean; codAmount: number; fragile: boolean; declared: number
  defaults: { docket: number; fuel: number }
}
export interface Quote {
  origin: Zone | null; dest: Zone | null; destOda: Zone | null; card: RateCard | null
  billWeight: number; minFreight: number
  charges: Pick<ChargeFields, 'rate_per_kg' | 'fuel_surcharge_pct' | 'docket_charge' | 'pickup_charge' | 'handling_charge' | 'packaging_charge' | 'extra_mile_charge' | 'cod_charge' | 'insurance_charge' | 'other_charges'>
  lines: string[]
}

const r2 = (n: number) => Math.round(n * 100) / 100

export function quote(data: RateData, i: QuoteInput): Quote {
  // Extra-mile (ODA) zones are an overlay: pricing uses the regular zone, the ODA zone only adds charges.
  const regular = data.zones.filter((z) => !z.is_oda), oda = data.zones.filter((z) => z.is_oda)
  const origin = zoneForPin(regular, i.originPin, i.originState)
  const dest = zoneForPin(regular, i.destPin, i.destState)
  const originOda = zoneForPin(oda, i.originPin), destOda = zoneForPin(oda, i.destPin)
  // Most specific active card wins: zone matches count double, mode/service single.
  let card: RateCard | null = null, best = -1
  for (const c of data.cards) {
    if (!c.is_active) continue
    const fwd = (!c.origin_zone_id || c.origin_zone_id === origin?.id) && (!c.dest_zone_id || c.dest_zone_id === dest?.id)
    const rev = !!c.both_directions && (!c.origin_zone_id || c.origin_zone_id === dest?.id) && (!c.dest_zone_id || c.dest_zone_id === origin?.id)
    if (!fwd && !rev) continue
    if (c.transport_mode && c.transport_mode !== i.mode) continue
    if (c.service_type && c.service_type !== i.service) continue
    const score = (c.origin_zone_id ? 2 : 0) + (c.dest_zone_id ? 2 : 0) + (c.transport_mode ? 1 : 0) + (c.service_type ? 1 : 0)
    if (score > best) { best = score; card = c }
  }
  const billWeight = Math.max(i.weight, Number(card?.min_weight ?? 0))
  const rate = Number(card?.rate_per_kg ?? 0)
  const minFreight = Number(card?.min_freight ?? 0)
  const freight = Math.max(r2(rate * billWeight), minFreight)

  const charges: Quote['charges'] = {
    rate_per_kg: rate,
    // The Business Settings defaults only apply when a rate card matched; with no rate card nothing is added automatically.
    fuel_surcharge_pct: !card ? 0 : card.fuel_pct != null ? Number(card.fuel_pct) : i.defaults.fuel,
    docket_charge: !card ? 0 : card.docket_charge != null ? Number(card.docket_charge) : i.defaults.docket,
    pickup_charge: 0, handling_charge: 0, packaging_charge: 0, extra_mile_charge: 0, cod_charge: 0, insurance_charge: 0, other_charges: 0,
  }
  const lines: string[] = []
  if (card) lines.push(`${card.name || 'Rate card'}: ₹${rate}/kg${minFreight ? `, min ₹${minFreight}` : ''}${Number(card.min_weight) ? `, min ${card.min_weight} kg` : ''}`)

  for (const r of data.rules) {
    if (!r.is_active) continue
    if (r.origin_zone_id && r.origin_zone_id !== origin?.id && r.origin_zone_id !== originOda?.id) continue
    if (r.dest_zone_id && r.dest_zone_id !== dest?.id && r.dest_zone_id !== destOda?.id) continue
    if (r.transport_mode && r.transport_mode !== i.mode) continue
    const ok = {
      always: true, pickup: i.pickup, delivery: i.delivery, cod: i.cod, fragile: i.fragile,
      dest_oda: !!destOda, origin_oda: !!originOda,
    }[r.applies_when]
    if (!ok) continue
    const a = Number(r.amount)
    let v = {
      fixed: a, per_kg: a * billWeight, per_box: a * Math.max(1, i.boxes),
      pct_freight: (a / 100) * freight, pct_declared: (a / 100) * i.declared, pct_cod: (a / 100) * i.codAmount,
    }[r.calc]
    v = r2(Math.max(v, Number(r.min_amount)))
    if (v <= 0) continue
    charges[r.target] = r2(Number(charges[r.target]) + v)
    lines.push(`${r.name}: ₹${v}`)
  }
  return { origin, dest, destOda, card, billWeight, minFreight, charges, lines }
}

let cache: RateData | null = null
let pending: Promise<RateData> | null = null
export function loadRates(force = false): Promise<RateData> {
  if (cache && !force) return Promise.resolve(cache)
  if (pending && !force) return pending
  pending = Promise.all([
    supabase.from('zones').select('*').order('sort_order'),
    supabase.from('rate_cards').select('*'),
    supabase.from('charge_rules').select('*'),
  ]).then(([z, c, r]) => {
    cache = { zones: (z.data as Zone[]) ?? [], cards: (c.data as RateCard[]) ?? [], rules: (r.data as ChargeRule[]) ?? [] }
    pending = null
    return cache
  })
  return pending
}
export function useRates() {
  const [data, setData] = useState<RateData | null>(cache)
  useEffect(() => { loadRates().then(setData) }, [])
  return data
}

/** Why no rate card matched: describes the closest card and what differs. */
export function explainNoMatch(data: RateData, q: Pick<Quote, 'origin' | 'dest'>, mode: string, service: string): string {
  const zn = (id: string | null) => (id ? data.zones.find((z) => z.id === id)?.name ?? '?' : 'Anywhere')
  if (!data.cards.some((c) => c.is_active)) return 'There are no active rate cards yet. Add one in Business Settings → Pricing.'
  if (!q.origin || !q.dest) {
    const missing = [!q.origin && 'From PIN', !q.dest && 'receiver PIN'].filter(Boolean).join(' and ')
    return `The ${missing} isn't in any zone. Add its PIN prefix (or state) to a zone in Business Settings → Pricing → Zones.`
  }
  let bestCard: RateCard | null = null, bestScore = -1, reasons: string[] = []
  for (const c of data.cards.filter((x) => x.is_active)) {
    const r: string[] = []
    const fwd = (!c.origin_zone_id || c.origin_zone_id === q.origin.id) && (!c.dest_zone_id || c.dest_zone_id === q.dest.id)
    const rev = (!c.origin_zone_id || c.origin_zone_id === q.dest.id) && (!c.dest_zone_id || c.dest_zone_id === q.origin.id)
    if (!fwd && !(rev && c.both_directions)) r.push(rev ? 'it is for the opposite direction (turn on “Both directions”)' : `its route is ${zn(c.origin_zone_id)} → ${zn(c.dest_zone_id)}`)
    if (c.transport_mode && c.transport_mode !== mode) r.push(`it is for ${c.transport_mode}, this booking is ${mode}`)
    if (c.service_type && c.service_type !== service) r.push(`it is for ${c.service_type}, this booking is ${service}`)
    const score = 10 - r.length * 3 + (rev ? 1 : 0)
    if (score > bestScore) { bestScore = score; bestCard = c; reasons = r }
  }
  return bestCard
    ? `Booking is ${q.origin.name} → ${q.dest.name}, ${mode} / ${service}. Closest card “${bestCard.name || zn(bestCard.origin_zone_id) + ' → ' + zn(bestCard.dest_zone_id)}” doesn't apply because ${reasons.join('; ')}.`
    : 'No matching rate card.'
}