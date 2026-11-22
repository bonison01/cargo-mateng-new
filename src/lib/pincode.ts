// /home/claude/cargoflow/src/lib/pincode.ts
// PIN code → city/state. Uses the free India Post API, and falls back to the
// postal-circle prefix table below if the API is unreachable.

export interface PinInfo {
  pincode: string
  city: string            // district
  state: string
  areas: string[]         // post office names
  source: 'api' | 'prefix'
}

// Longest-prefix match. 3-digit entries override 2-digit ones.
const PREFIX: Record<string, string> = {
  '11': 'Delhi', '12': 'Haryana', '13': 'Haryana', '14': 'Punjab', '15': 'Punjab', '16': 'Punjab', '160': 'Chandigarh',
  '17': 'Himachal Pradesh', '18': 'Jammu and Kashmir', '19': 'Jammu and Kashmir', '194': 'Ladakh',
  '20': 'Uttar Pradesh', '21': 'Uttar Pradesh', '22': 'Uttar Pradesh', '23': 'Uttar Pradesh', '24': 'Uttar Pradesh',
  '246': 'Uttarakhand', '247': 'Uttarakhand', '248': 'Uttarakhand', '249': 'Uttarakhand', '25': 'Uttar Pradesh',
  '26': 'Uttar Pradesh', '262': 'Uttarakhand', '263': 'Uttarakhand', '27': 'Uttar Pradesh', '28': 'Uttar Pradesh',
  '30': 'Rajasthan', '31': 'Rajasthan', '32': 'Rajasthan', '33': 'Rajasthan', '34': 'Rajasthan',
  '36': 'Gujarat', '37': 'Gujarat', '38': 'Gujarat', '39': 'Gujarat', '396': 'Gujarat',
  '40': 'Maharashtra', '403': 'Goa', '41': 'Maharashtra', '42': 'Maharashtra', '43': 'Maharashtra', '44': 'Maharashtra',
  '45': 'Madhya Pradesh', '46': 'Madhya Pradesh', '47': 'Madhya Pradesh', '48': 'Madhya Pradesh', '49': 'Chhattisgarh',
  '50': 'Telangana', '51': 'Andhra Pradesh', '52': 'Andhra Pradesh', '53': 'Andhra Pradesh',
  '56': 'Karnataka', '57': 'Karnataka', '58': 'Karnataka', '59': 'Karnataka',
  '60': 'Tamil Nadu', '605': 'Puducherry', '61': 'Tamil Nadu', '62': 'Tamil Nadu', '63': 'Tamil Nadu', '64': 'Tamil Nadu',
  '67': 'Kerala', '68': 'Kerala', '682': 'Kerala', '69': 'Kerala',
  '70': 'West Bengal', '71': 'West Bengal', '72': 'West Bengal', '73': 'West Bengal', '737': 'Sikkim', '74': 'West Bengal',
  '744': 'Andaman and Nicobar Islands', '75': 'Odisha', '76': 'Odisha', '77': 'Odisha', '78': 'Assam',
  '790': 'Arunachal Pradesh', '791': 'Arunachal Pradesh', '792': 'Arunachal Pradesh', '793': 'Meghalaya', '794': 'Meghalaya',
  '795': 'Manipur', '796': 'Mizoram', '797': 'Nagaland', '798': 'Nagaland', '799': 'Tripura',
  '80': 'Bihar', '81': 'Bihar', '814': 'Jharkhand', '815': 'Jharkhand', '816': 'Jharkhand', '82': 'Bihar',
  '822': 'Jharkhand', '825': 'Jharkhand', '826': 'Jharkhand', '827': 'Jharkhand', '828': 'Jharkhand', '829': 'Jharkhand',
  '83': 'Jharkhand', '84': 'Bihar', '85': 'Bihar',
}

export function stateFromPrefix(pin: string): string {
  return PREFIX[pin.slice(0, 3)] ?? PREFIX[pin.slice(0, 2)] ?? ''
}

// Fix India Post naming differences so values match our state dropdown.
const NORMALISE: Record<string, string> = {
  'Andaman & Nicobar Islands': 'Andaman and Nicobar Islands', 'Jammu & Kashmir': 'Jammu and Kashmir',
  'Dadra & Nagar Haveli': 'Dadra and Nagar Haveli and Daman and Diu', 'Daman & Diu': 'Dadra and Nagar Haveli and Daman and Diu',
  'Dadra and Nagar Haveli and Daman and Diu': 'Dadra and Nagar Haveli and Daman and Diu', Pondicherry: 'Puducherry',
  Orissa: 'Odisha', 'Chattisgarh': 'Chhattisgarh', 'New Delhi': 'Delhi',
}

const cache = new Map<string, PinInfo | null>()

export const isPin = (p: string) => /^[1-9][0-9]{5}$/.test(p)

export async function lookupPincode(pin: string): Promise<PinInfo | null> {
  if (!isPin(pin)) return null
  if (cache.has(pin)) return cache.get(pin)!
  let info: PinInfo | null = null
  try {
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), 4000)
    const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`, { signal: ctl.signal })
    clearTimeout(t)
    const json = await res.json()
    const po = json?.[0]?.PostOffice as { Name: string; District: string; State: string }[] | null
    if (json?.[0]?.Status === 'Success' && po?.length) {
      info = {
        pincode: pin, city: po[0].District, state: NORMALISE[po[0].State] ?? po[0].State,
        areas: po.map((p) => p.Name), source: 'api',
      }
    }
  } catch {
    /* offline / blocked → fallback */
  }
  if (!info) {
    const state = stateFromPrefix(pin)
    info = state ? { pincode: pin, city: '', state, areas: [], source: 'prefix' } : null
  }
  cache.set(pin, info)
  return info
}