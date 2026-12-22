// /home/claude/cargoflow/src/lib/customerCode.ts
// Customer codes (customers.customer_code): typed when adding a B2B customer, and used as the
// optional "vendor code" in bulk upload to book shipments under that customer.
import { supabase } from './supabase'

export const CODE_RE = /^[A-Z0-9-]{2,12}$/

/** "  roj ee " → "ROJEE" (same rule as the database trigger). */
export const normalizeCode = (s?: string | null) => (s ?? '').trim().replace(/\s+/g, '').toUpperCase()

/** Returns an error message, or '' if the code is fine (empty is fine too). */
export function codeError(raw: string): string {
  const c = normalizeCode(raw)
  if (!c) return ''
  if (!CODE_RE.test(c)) return 'Use 2–12 letters, numbers or dashes'
  return ''
}

/** Suggests a code from the name: "Rojee Traders" → "ROJTRA", "Amazon" → "AMAZON". */
export function suggestCode(name: string): string {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean)
  if (!words.length) return ''
  const c = words.length === 1 ? words[0].slice(0, 6) : words.slice(0, 3).map((w) => w.slice(0, 3)).join('')
  return c.slice(0, 12)
}

/** True if another customer already uses this code. Pass the current customer's id when editing. */
export async function codeTaken(raw: string, exceptId?: string | null): Promise<boolean> {
  const c = normalizeCode(raw)
  if (!c) return false
  let q = supabase.from('customers').select('id', { count: 'exact', head: true }).eq('customer_code', c)
  if (exceptId) q = q.neq('id', exceptId)
  const { count } = await q
  return (count ?? 0) > 0
}

export type CodeCustomer = {
  id: string; customer_code: string; name: string; company?: string | null; phone?: string | null
  address?: string | null; city?: string | null; state?: string | null; pincode?: string | null; gstin?: string | null
  customer_type?: string | null; is_active?: boolean | null
}

/** Looks up many codes at once → Map(CODE → customer). Unknown codes are missing from the map. */
export async function resolveCodes(codes: string[]): Promise<Map<string, CodeCustomer>> {
  const uniq = [...new Set(codes.map(normalizeCode).filter(Boolean))]
  const map = new Map<string, CodeCustomer>()
  for (let i = 0; i < uniq.length; i += 150) {
    const { data } = await supabase.from('customers').select('*').in('customer_code', uniq.slice(i, i + 150))
    for (const c of (data as CodeCustomer[]) ?? []) map.set(normalizeCode(c.customer_code), c)
  }
  return map
}