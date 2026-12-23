// /home/claude/cargoflow/src/lib/bagBoxes.ts
// Box-level bagging: a booking's boxes can be spread over several bags.
// Reads the bag_contents view (migration 034): one row per bag × booking, with the box numbers in that bag.
import { supabase } from './supabase'

export type BagContent = {
  bag_id: string; shipment_id: string; bag_code: string; bag_status: string
  boxes: number; piece_nos: number[] | null; total_boxes: number; box_weight: number
  /** Box numbers in this bag already delivered to the customer (migration 036). */
  delivered_nos?: number[] | null
}

/** All boxes of this booking in this bag have been delivered. */
export const allDelivered = (c: BagContent) => !!c.piece_nos?.length && !!c.delivered_nos && c.piece_nos.every((n) => c.delivered_nos!.includes(n))

/** Where each box of a booking is. bag_id null = not in a bag yet. */
export type BoxSpot = { piece_no: number; bag_id: string | null; bag_code: string | null; bag_status: string | null; delivered?: boolean }

/** "box 2", "boxes 1, 3", "all 3 boxes" (for the boxes of one booking inside one bag). */
export function boxesText(c: Pick<BagContent, 'boxes' | 'piece_nos' | 'total_boxes'>): string {
  if (!c.piece_nos || c.boxes >= c.total_boxes) return c.total_boxes > 1 ? `all ${c.total_boxes} boxes` : '1 box'
  return `${c.boxes === 1 ? 'box' : 'boxes'} ${c.piece_nos.join(', ')} of ${c.total_boxes}`
}

/** Is this booking split: boxes in more than one bag, or only some boxes bagged? */
export function isSplit(list: BagContent[] | undefined, pieces: number): boolean {
  if (!list?.length) return false
  return list.length > 1 || list.reduce((a, c) => a + c.boxes, 0) < Math.max(pieces, list[0].total_boxes)
}

/** Bag rows per booking, for the given bookings (only worth asking for bookings with more than 1 box). */
export async function loadShipmentBags(shipmentIds: string[]): Promise<Record<string, BagContent[]>> {
  const out: Record<string, BagContent[]> = {}
  for (let i = 0; i < shipmentIds.length; i += 150) {
    const { data } = await supabase.from('bag_contents').select('*').in('shipment_id', shipmentIds.slice(i, i + 150))
    for (const c of (data as BagContent[]) ?? []) (out[c.shipment_id] ??= []).push(c)
  }
  for (const k in out) out[k].sort((a, b) => a.bag_code.localeCompare(b.bag_code))
  return out
}

/** Where every box of each booking is. Bookings saved without box rows get boxes 1..pieces in the booking's bag. */
export async function loadBoxSpots(ships: { id: string; pieces: number; bag_id: string | null; bags?: { bag_code: string; status: string } | null }[]): Promise<Record<string, BoxSpot[]>> {
  const out: Record<string, BoxSpot[]> = {}
  if (!ships.length) return out
  const { data } = await supabase.from('parcels').select('shipment_id, piece_no, bag_id, delivered_at, bags(bag_code, status)')
    .in('shipment_id', ships.map((s) => s.id)).order('piece_no')
  type P = { shipment_id: string; piece_no: number; bag_id: string | null; delivered_at: string | null; bags: { bag_code: string; status: string } | null }
  for (const p of (data as unknown as P[]) ?? []) {
    (out[p.shipment_id] ??= []).push({ piece_no: p.piece_no, bag_id: p.bag_id, bag_code: p.bags?.bag_code ?? null, bag_status: p.bags?.status ?? null, delivered: !!p.delivered_at })
  }
  for (const s of ships) {
    if (out[s.id]?.length) continue
    out[s.id] = Array.from({ length: Math.max(1, s.pieces) }, (_, i) => ({
      piece_no: i + 1, bag_id: s.bag_id, bag_code: s.bags?.bag_code ?? null, bag_status: s.bags?.status ?? null,
    }))
  }
  return out
}

/**
 * Bookings in the given bags, one row per bag × booking. Each row is the booking's columns, with
 * bag_id set to THAT bag (not the booking's lead bag) and box info for that bag.
 */
export type InBag<T> = T & { bag_id: string; boxes_here: number; piece_nos: number[] | null; total_boxes: number; weight_here: number }
export async function loadBagItems<T extends { id: string; actual_weight: number | string; pieces: number }>(bagIds: string[], cols: string): Promise<InBag<T>[]> {
  if (!bagIds.length) return []
  const { data: c } = await supabase.from('bag_contents').select('*').in('bag_id', bagIds)
  const contents = (c as BagContent[]) ?? []
  const ids = [...new Set(contents.map((x) => x.shipment_id))]
  const ships = new Map<string, T>()
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await supabase.from('shipments').select(cols).in('id', ids.slice(i, i + 150))
    for (const s of (data as unknown as T[]) ?? []) ships.set(s.id, s)
  }
  const rows: InBag<T>[] = []
  for (const x of contents) {
    const s = ships.get(x.shipment_id)
    if (!s) continue
    const whole = !x.piece_nos || x.boxes >= x.total_boxes
    const kg = Number(s.actual_weight) || 0
    const weight_here = whole ? kg : (Number(x.box_weight) > 0 ? Number(x.box_weight) : (kg * x.boxes) / Math.max(1, x.total_boxes))
    rows.push({ ...s, bag_id: x.bag_id, boxes_here: x.boxes, piece_nos: x.piece_nos, total_boxes: x.total_boxes, weight_here: Math.round(weight_here * 1000) / 1000 })
  }
  return rows.sort((a, b) => String((a as unknown as { awb_number?: string }).awb_number ?? '').localeCompare(String((b as unknown as { awb_number?: string }).awb_number ?? '')))
}