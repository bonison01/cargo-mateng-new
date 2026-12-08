// /home/claude/cargoflow/src/lib/estimate.ts

// Internal pricing used only to compute an estimate. These numbers are never displayed on the public site.
const TABLE = {
  Express: { perKg: 200, days: '1–3 days' },
  Normal: { perKg: 170, days: '5–8 days' },
} as const
const RESTRICTED_PER_BOX = 500
const DOCKET = 80

export type Service = keyof typeof TABLE
export const SERVICE_OPTIONS = Object.keys(TABLE) as Service[]
export const deliveryDays = (s: Service) => TABLE[s].days

export function estimate(o: { service: Service; weight: number; restrictedBoxes: number; docket: boolean }) {
  const billed = Math.ceil(Math.max(0, o.weight) * 2) / 2 // rounded up to 0.5 kg
  const total = billed * TABLE[o.service].perKg + Math.max(0, o.restrictedBoxes) * RESTRICTED_PER_BOX + (o.docket ? DOCKET : 0)
  return { total: Math.round(total), billedWeight: billed, days: TABLE[o.service].days }
}