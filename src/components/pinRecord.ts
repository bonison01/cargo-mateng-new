// /home/claude/cargoflow/src/components/pinRecord.ts
import type { Dispatch, SetStateAction } from 'react'
import { isPin, lookupPincode } from '../lib/pincode'

/** Same as the booking form's PIN auto-fill, for any record with pincode/city/state fields. */
export async function applyPinToRecord<T extends { pincode: string | null; city: string | null; state: string | null }>(
  pin: string, set: Dispatch<SetStateAction<T>>,
) {
  set((r) => ({ ...r, pincode: pin }))
  if (!isPin(pin)) return
  const info = await lookupPincode(pin)
  if (info) set((r) => (r.pincode === pin ? { ...r, state: info.state, city: info.city || r.city } : r))
}