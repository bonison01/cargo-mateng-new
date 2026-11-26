// /home/claude/cargoflow/src/lib/dashboardCards.ts
// Dashboard cards an admin can turn on or off for each user (Users & access → Dashboard).
// Keep the keys in step with dashboard_cards_for() in supabase/016_logo_dashboard.sql.
export const DASHBOARD_CARDS: { key: string; label: string; group: 'Shipments' | 'Money' | 'Lists & charts'; desc: string }[] = [
  { key: 'today', label: 'Booked today', group: 'Shipments', desc: 'New bookings today and all-time count' },
  { key: 'pending', label: 'Pending', group: 'Shipments', desc: 'Not yet received at the destination warehouse' },
  { key: 'pickup', label: 'Awaiting pickup', group: 'Shipments', desc: 'Pickups still to collect' },
  { key: 'transit', label: 'In transit', group: 'Shipments', desc: 'Picked up, in transit, out for delivery' },
  { key: 'delivered', label: 'Delivered', group: 'Shipments', desc: 'Delivered bookings' },
  { key: 'exceptions', label: 'Exceptions', group: 'Shipments', desc: 'On hold and RTO' },
  { key: 'revenue', label: 'Revenue this month', group: 'Money', desc: 'Booking value this month (also on the chart)' },
  { key: 'cod', label: 'COD to collect', group: 'Money', desc: 'Undelivered cash-on-delivery value' },
  { key: 'dues', label: 'Payment dues', group: 'Money', desc: 'Money still to be received, and overdue' },
  { key: 'pending_list', label: 'Pending orders list', group: 'Lists & charts', desc: 'Oldest bookings not yet at the destination' },
  { key: 'chart', label: 'Bookings chart', group: 'Lists & charts', desc: 'Bookings per day, last 14 days' },
  { key: 'status', label: 'By status & mode', group: 'Lists & charts', desc: 'Counts per status and transport mode' },
  { key: 'recent', label: 'Recent bookings', group: 'Lists & charts', desc: 'Latest bookings' },
]
const ALL = DASHBOARD_CARDS.map((c) => c.key)
const MONEY = ['revenue', 'cod', 'dues']

/** What a user sees when the admin hasn't picked cards for them (mirrors the database). */
export function defaultCards(jobs: string[]): string[] {
  if (jobs.includes('admin') || jobs.includes('accounts') || jobs.includes('reports')) return ALL
  return ALL.filter((k) => !MONEY.includes(k))
}