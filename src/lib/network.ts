// /home/claude/cargoflow/src/lib/network.ts
// Which side of the business the screens show: our own network ('own') or bookings made through a
// third-party carrier such as India Post ('tp'). Switched from the header; remembered on this device.
import { useSyncExternalStore } from 'react'

export type Network = 'own' | 'tp'
const KEY = 'mateng.network'
const listeners = new Set<() => void>()

function read(): Network {
  try { return localStorage.getItem(KEY) === 'tp' ? 'tp' : 'own' } catch { return 'own' }
}
let current: Network = read()
if (typeof document !== 'undefined') document.documentElement.dataset.network = current

export function setNetwork(n: Network) {
  current = n
  try { localStorage.setItem(KEY, n) } catch { /* private mode */ }
  document.documentElement.dataset.network = n
  listeners.forEach((l) => l())
}

export function useNetwork() {
  const network = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => current)
  return { network, tp: network === 'tp', setNetwork }
}

/** Plain read for code outside React (e.g. caches keyed by side). */
export const getNetwork = () => current

export const CARRIER_LIST = ['India Post', 'DTDC', 'Delhivery', 'Blue Dart', 'Professional Couriers', 'Shree Maruti', 'Trackon', 'XpressBees', 'Ecom Express', 'Ekart', 'Shadowfax', 'Other'] as const

/** Public tracking page of a carrier for a tracking number, when we know it. */
export function carrierTrackUrl(carrier: string | null | undefined, no: string | null | undefined) {
  if (!no) return null
  const c = (carrier ?? '').toLowerCase()
  if (c.includes('india post')) return 'https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx'
  if (c.includes('dtdc')) return `https://www.dtdc.in/tracking.asp?strCnno=${encodeURIComponent(no)}`
  if (c.includes('delhivery')) return `https://www.delhivery.com/track/package/${encodeURIComponent(no)}`
  if (c.includes('blue dart')) return `https://www.bluedart.com/tracking?trackfor=0&trackNo=${encodeURIComponent(no)}`
  return null
}