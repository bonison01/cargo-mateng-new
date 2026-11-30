// /home/claude/cargoflow/src/lib/splitDetails.ts
/**
 * Split "Ningthou Traders, 9876543210, Thangal Bazar, Imphal 795001" into name / phone / address / PIN.
 * Works in any order: the 10-digit mobile number is the phone, the 6-digit number is the PIN,
 * the first other part is the name and the rest is the address.
 */
export function splitDetails(text: string) {
  const parts = text.split(/[,;\n|]+/).map((p) => p.trim()).filter(Boolean)
  let phone = '', pincode = ''
  const rest: string[] = []
  for (let p of parts) {
    if (!phone) {
      const m = p.match(/(?:\+?91[\s-]?)?0?([6-9]\d{4}[\s-]?\d{5})(?!\d)/)
      if (m) { phone = m[1].replace(/\D/g, ''); p = p.replace(m[0], '').replace(/\b(ph|phone|mob|mobile|m)\b[:.\s-]*/i, '').trim() }
    }
    if (!pincode) {
      const m = p.match(/(?:^|\D)(\d{6})(?!\d)/)
      if (m) { pincode = m[1]; p = p.replace(m[1], '').replace(/\b(pin|pincode|pin code)\b[:.\s-]*/i, '').replace(/[-–\s]+$/, '').trim() }
    }
    if (p) rest.push(p)
  }
  const name = rest.shift() ?? ''
  return { name, phone, address: rest.join(', '), pincode }
}