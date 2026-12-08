// /home/claude/cargoflow/src/lib/publicQuote.ts
import { supabase } from './supabase'

export interface QuoteOption { service: string; mode: string | null; total: number; billed_weight: number }

export interface QuoteArgs {
  originPin: string; originState?: string
  destPin: string; destState?: string
  weight: number; boxes?: number
  pickup?: boolean; delivery?: boolean; cod?: boolean; codAmount?: number; fragile?: boolean; declared?: number
}

/** A rate card may have no service set ("Any"): show it as Standard. */
export const serviceLabel = (s: string) => s || 'Standard'

/** Price a route from the database. Returns one option per available service, cheapest first. Empty = no service. */
export async function getQuote(a: QuoteArgs): Promise<QuoteOption[]> {
  const { data, error } = await supabase.rpc('public_quote', {
    p: {
      origin_pin: a.originPin, origin_state: a.originState ?? null,
      dest_pin: a.destPin, dest_state: a.destState ?? null,
      weight: a.weight, boxes: a.boxes ?? 1,
      pickup: !!a.pickup, delivery: !!a.delivery, cod: !!a.cod, cod_amount: a.codAmount ?? 0,
      fragile: !!a.fragile, declared: a.declared ?? 0,
    },
  })
  if (error) throw error
  return (data as QuoteOption[]) ?? []
}