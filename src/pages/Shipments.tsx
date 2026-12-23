// /home/claude/cargoflow/src/pages/Shipments.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router-dom'
import {
  ChevronDown, ChevronLeft, ChevronRight, Copy, Eye, FileText, Lock, MoreHorizontal, Package, Pencil, Plus,
  Printer, Receipt, Scale, Search, Trash2, SlidersHorizontal, Tag, X, Zap, Download, ExternalLink, IndianRupee, ScanLine, CheckSquare, Phone, Navigation, Link2, MapPin, Globe,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { CARRIER_LIST, carrierTrackUrl, useNetwork } from '../lib/network'
import { fmtDate, inr } from '../lib/charges'
import { MODES, PAYMENT_MODES, STATUSES, type Bag, type Location, type Shipment } from '../lib/types'
import { Spinner, StatusBadge } from '../components/ui'
import { BAG_RELEASED, CLOSED_STATUSES, PAY_LABEL, PAY_STYLE, payInfo, statusGate } from '../lib/shipmentRules'
import StatusModal from '../components/StatusModal'
import BagDrawer from '../components/BagDrawer'
import BulkPayLinks from '../components/BulkPayLinks'
import WeighModal from '../components/WeighModal'
import EditShipmentModal from '../components/EditShipmentModal'
import QuickView from '../components/QuickView'
import PaymentPanel from '../components/PaymentPanel'
import { LINK_OPEN, latestPayLink, msgCarrier, payMessage, payPageUrl, publicInvoiceUrl } from '../lib/payLinks'
import CameraScanner from '../components/CameraScanner'
import { parseScan, useScannerWedge } from '../lib/scan'
import { PdfIcon } from '../components/icons'
import BoxPicker from '../components/BoxPicker'
import DeleteCodeModal from '../components/DeleteCodeModal'
import { allDelivered, boxesText, isSplit, loadBagItems, loadBoxSpots, loadShipmentBags, type BagContent, type BoxSpot } from '../lib/bagBoxes'

type DeliveryEvent = { status: string; received_pieces: number | null; event_time?: string; created_at?: string }
type Row = Shipment & {
  bags: { bag_code: string; status: string } | null; shipment_events?: DeliveryEvent[]
  sender_customer_id?: string | null; receiver_customer_id?: string | null; sender_company?: string | null; sender_pincode?: string | null
}
/** Customer linked to a booking (sender / billed), for the B2B code chip. */
type CustLite = { id: string; customer_code: string | null; customer_type: string | null; name: string; company: string | null }
const custCache = new Map<string, CustLite>()

// Results kept while the app is open: going back to Shipments shows the last list instantly,
// then refreshes it in the background.
const listCache = new Map<string, { rows: Row[]; hasMore: boolean }>()
const countCache = new Map<string, Record<string, number>>()
let lastList: { rows: Row[]; hasMore: boolean } | null = null
let lastCounts: Record<string, number> | null = null
/** The list as you left it (tab, page, filters, scroll, last booking touched), restored when you come back. */
type Snap = {
  view: string; page: number; pageSize: number; sort: 'new' | 'old' | 'amount'; q: string; preset: DatePreset; from: string; to: string
  status: string; mode: string; pay: string; inv: InvF; carrierF: string; via: '' | 'web' | 'staff'; dueSub: '' | 'final' | 'estimate'; scrollY: number; focus: string | null
}
let snap: Snap | null = null
let coName = '' // company name for payment messages, fetched once
/** Invoice filter: finalized (any) / finalized with payment due / finalized and fully paid / estimate only. */
type InvF = '' | 'final' | 'final_due' | 'final_paid' | 'estimate'
const INV_NAMES: Record<string, string> = { final_due: 'Final invoice · payment due', final_paid: 'Final invoice · fully paid', final: 'Final invoice (any)', estimate: 'Not finalized (estimate)' }

/** Full booking rows (for Edit / Weigh), kept briefly so repeat opens are instant. */
const FULL_TTL = 5_000 // short, so Weigh never shows charges that were changed elsewhere a moment ago
const fullCache = new Map<string, { t: number; p: Promise<Shipment | null> }>()
/** Start (or reuse) the request for a full booking row. Safe to call on hover/touch. */
function fetchFull(id: string): Promise<Shipment | null> {
  const hit = fullCache.get(id)
  if (hit && Date.now() - hit.t < FULL_TTL) return hit.p
  const p = Promise.resolve(supabase.from('shipments').select('*').eq('id', id).single())
    .then(({ data }) => {
      if (!data) fullCache.delete(id)
      return (data as Shipment | null) ?? null
    })
    .catch(() => { fullCache.delete(id); return null })
  fullCache.set(id, { t: Date.now(), p })
  return p
}

/** Only the columns the list shows — much lighter than select('*'). Full rows are fetched when editing. */
const LIST_COLS = [
  'id', 'awb_number', 'booking_date', 'status', 'transport_mode', 'service_type', 'pieces', 'actual_weight', 'chargeable_weight',
  'needs_review', 'booked_via', 'pickup_required', 'delivery_required', 'payment_mode', 'cod_amount', 'sender_name', 'sender_phone', 'sender_city',
  'sender_company', 'sender_pincode', 'sender_customer_id', 'billed_customer_id',
  'receiver_name', 'receiver_phone', 'receiver_city', 'receiver_pincode', 'total_amount', 'paid_amount', 'invoice_finalized',
  'bag_id', 'location_id', 'created_at', 'is_third_party', 'third_party_carrier', 'third_party_awb',
  'invoice_number', 'sender_email', 'receiver_email', 'billing_name', 'billing_phone', 'billing_email', // payment link
].join(', ') + ', bags(bag_code, status), shipment_events(*)'

// ───────── views (the tabs) ─────────
type View = 'open' | 'all' | 'nobag' | 'transit' | 'ready' | 'review' | 'due' | 'delivered' | 'notrack' | 'tptransit' | 'cancelled'
const VIEWS: { key: View; label: string; hint: string }[] = [
  { key: 'open', label: 'Active', hint: 'Not delivered, plus delivered bookings still needing payment or details' },
  { key: 'nobag', label: 'To bag', hint: 'Open bookings not in a bag yet' },
  { key: 'transit', label: 'In transit', hint: 'In a bag that has not arrived at the warehouse yet' },
  { key: 'ready', label: 'At destination', hint: 'Bag arrived at the warehouse; ready for delivery updates' },
  { key: 'review', label: 'Needs details', hint: 'Quick bookings without a final invoice' },
  { key: 'due', label: 'Payment due', hint: 'Money still to be received' },
  { key: 'delivered', label: 'Delivered', hint: 'Delivered bookings' },
  { key: 'all', label: 'All', hint: 'Every booking, including delivered and cancelled' },
]
// Third-party side: no bags; what matters is whether the carrier's tracking ID is in yet.
const TP_VIEWS: { key: View; label: string; hint: string }[] = [
  { key: 'open', label: 'Active', hint: 'Not booked with the carrier yet, or still needing payment or details' },
  { key: 'notrack', label: 'To book with carrier', hint: 'Taken by us, not yet booked with the carrier: add the carrier tracking ID' },
  { key: 'tptransit', label: 'Booked with carrier', hint: 'Handed to the carrier: they track it on their site from here' },
  { key: 'review', label: 'Needs details', hint: 'Quick bookings without a final invoice' },
  { key: 'due', label: 'Payment due', hint: 'Money still to be received' },
  { key: 'cancelled', label: 'Cancelled', hint: 'Cancelled third-party bookings' },
  { key: 'all', label: 'All', hint: 'Every third-party booking' },
]
/** "Active" = everything in To bag, In transit, At destination, Needs details and Payment due together. */
const ACTIVE_OR = 'status.neq.Delivered,balance_due.gt.0,needs_review.is.true'
/** Third party: done on our side once booked with the carrier (or cancelled), unless money or details are pending. */
const TP_ACTIVE_OR = 'status.not.in.("Booked with Carrier","Delivered","Cancelled"),balance_due.gt.0,needs_review.is.true'
const TP_DONE = '("Booked with Carrier","Delivered","Cancelled","RTO")'
const OPEN = `(${CLOSED_STATUSES.map((s) => `"${s}"`).join(',')})`
/** A bag that has arrived at the warehouse releases its bookings (this replaces the old Received / Closed bag statuses). */
const ARRIVED = 'Arrived at Warehouse'
const RELEASED = `("${ARRIVED}")`

/** Display only: an "In Transit" booking whose bag has arrived is shown as "At Warehouse". */
const atWarehouse = (s: Row) => s.status === 'In Transit' && s.bags?.status === ARRIVED

/** Boxes still to be handed over after a short delivery (from the latest "Delivered" update). */
function boxesLeft(s: Row): number {
  if (s.status !== 'Delivered') return 0
  const when = (e: DeliveryEvent) => Date.parse(e.event_time ?? e.created_at ?? '') || 0
  const last = (s.shipment_events ?? [])
    .filter((e) => e.status === 'Delivered' && e.received_pieces != null)
    .sort((a, b) => when(b) - when(a))[0]
  return last ? Math.max(0, Number(s.pieces) - Number(last.received_pieces)) : 0
}

type DatePreset = 'all' | 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'lastmonth' | 'custom'
const DATE_LABEL: Record<DatePreset, string> = {
  all: 'Any date', today: 'Today', yesterday: 'Yesterday', '7d': 'Last 7 days', '30d': 'Last 30 days', month: 'This month', lastmonth: 'Last month', custom: 'Custom…',
}
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
function dateRange(p: DatePreset, from: string, to: string): [string, string] {
  const t = new Date(), day = 864e5
  switch (p) {
    case 'today': return [iso(t), iso(t)]
    case 'yesterday': return [iso(new Date(+t - day)), iso(new Date(+t - day))]
    case '7d': return [iso(new Date(+t - 6 * day)), iso(t)]
    case '30d': return [iso(new Date(+t - 29 * day)), iso(t)]
    case 'month': return [iso(new Date(t.getFullYear(), t.getMonth(), 1)), iso(t)]
    case 'lastmonth': return [iso(new Date(t.getFullYear(), t.getMonth() - 1, 1)), iso(new Date(t.getFullYear(), t.getMonth(), 0))]
    case 'custom': return [from, to]
    default: return ['', '']
  }
}

const SEARCH_COLS = [
  'awb_number', 'invoice_number', 'sender_name', 'sender_company', 'sender_phone', 'sender_city', 'sender_pincode', 'sender_gstin',
  'receiver_name', 'receiver_company', 'receiver_phone', 'receiver_city', 'receiver_pincode', 'receiver_gstin',
  'billing_name', 'billing_company', 'billing_phone', 'product_description', 'customer_invoice_no', 'third_party_awb',
]

/** Small dropdown that closes on outside click. */
function Pop({ button, children, align = 'right', width = 'w-48' }: { button: (open: boolean) => React.ReactNode; children: React.ReactNode; align?: 'left' | 'right'; width?: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  return (
    <div ref={ref} className="relative">
      <div onClick={() => setOpen(!open)}>{button(open)}</div>
      {open && (
        <div className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} z-30 mt-1.5 ${width} max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-xl`}
          onClick={(e) => { if ((e.target as HTMLElement).closest('[data-close]')) setOpen(false) }}>
          {children}
        </div>
      )}
    </div>
  )
}
const mi = 'flex w-full items-center gap-2.5 px-3 py-2 text-left text-slate-700 hover:bg-slate-50'
const iconBtn = 'grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-ink'

export default function Shipments() {
  const { hasJob, profile, myLocations, currentLocation, setCurrentLocationId } = useAuth()
  const { tp } = useNetwork()
  const [params] = useSearchParams()
  // Coming back (browser Back, or a "Back to Shipments" link): reopen the list exactly where it was.
  const navType = useNavigationType()
  const routeState = useLocation().state as { restore?: boolean; focus?: string } | null
  const [init] = useState(() => (snap && (navType === 'POP' || routeState?.restore) && !params.get('review') ? snap : null))
  const focusId = routeState?.focus ?? init?.focus ?? null
  const [rows, setRows] = useState<Row[]>(() => lastList?.rows ?? [])
  const [hasMore, setHasMore] = useState(() => lastList?.hasMore ?? false)
  const [counts, setCounts] = useState<Partial<Record<View, number>>>(() => lastCounts ?? {})
  const [loading, setLoading] = useState(!lastList)
  const [page, setPage] = useState(init?.page ?? 0)
  const [pageSize, setPageSize] = useState(init?.pageSize ?? 25)
  const [sort, setSort] = useState<'new' | 'old' | 'amount'>(init?.sort ?? 'new')

  const [view, setView] = useState<View>(params.get('review') === '1' ? 'review' : (init?.view as View) ?? 'open')
  const [q, setQ] = useState(init?.q ?? '')
  const [preset, setPreset] = useState<DatePreset>(init?.preset ?? 'all')
  const [from, setFrom] = useState(init?.from ?? '')
  const [to, setTo] = useState(init?.to ?? '')
  const [status, setStatus] = useState(init?.status ?? '')
  const [mode, setMode] = useState(init?.mode ?? '')
  const [pay, setPay] = useState(init?.pay ?? '')
  const [inv, setInv] = useState<InvF>(init?.inv ?? '')
  const [loc, setLoc] = useState('')
  const [carrierF, setCarrierF] = useState(init?.carrierF ?? '')
  const [via, setVia] = useState<'' | 'web' | 'staff'>(init?.via ?? (params.get('web') === '1' ? 'web' : ''))
  useEffect(() => { if (params.get('web') === '1') setVia('web') }, [params]) // opened from the notification bell
  // Payment due tab: all / final invoice / not finalized
  const [dueSub, setDueSub] = useState<'' | 'final' | 'estimate'>(init?.dueSub ?? '')
  const [trackFor, setTrackFor] = useState<Row | null>(null)
  const views = tp ? TP_VIEWS : VIEWS

  // ── origin: one location's sender PINs at a time (never mixed). "Other" = PINs no location covers (admin). ──
  // "All" (every origin together) and "Other PINs" are for admins and people with access to all locations.
  const fullAccess = hasJob('admin') || !!profile?.all_locations
  const [originMode, setOriginModeState] = useState<'loc' | 'all' | 'other'>(() => {
    try { const v = sessionStorage.getItem('mateng.shipOrigin'); return v === 'all' || v === 'other' ? v : 'loc' } catch { return 'loc' }
  })
  const setOriginMode = (m: 'loc' | 'all' | 'other') => { setOriginModeState(m); try { sessionStorage.setItem('mateng.shipOrigin', m) } catch { /* ignore */ } }
  const mode0 = fullAccess ? originMode : 'loc'
  const otherOrigin = mode0 === 'other'
  const pinsOf = (l: Location) => [l.pincode, ...(l.origin_pincodes ?? [])].filter(Boolean)
  const origin = useMemo(() => {
    if (mode0 === 'all') return {}
    if (mode0 === 'other') return { not: [...new Set(myLocations.flatMap(pinsOf))].sort() }
    if (currentLocation) return { pins: pinsOf(currentLocation) }
    return {}
  }, [mode0, currentLocation, myLocations]) // eslint-disable-line react-hooks/exhaustive-deps
  const originKey = JSON.stringify(origin)
  // picking a location in the header switches back to that location's bookings
  const prevLoc = useRef(currentLocation?.id)
  useEffect(() => {
    if (prevLoc.current && prevLoc.current !== currentLocation?.id && originMode !== 'loc') setOriginMode('loc')
    prevLoc.current = currentLocation?.id
  }, [currentLocation?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const [selected, setSelected] = useState<string[]>([])
  const [selectMode, setSelectMode] = useState(false) // phones: checkboxes only while selecting
  const [sheet, setSheet] = useState(false)           // phones: filters sheet
  const [scanning, setScanning] = useState(false)
  // a scanned box label "AWB-02" or bag tag searches for it across every tab
  const onScan = (raw: string) => {
    const s = parseScan(raw)
    setQ(s.kind === 'awb' ? s.awb : s.kind === 'bag' ? s.code : s.text)
    setView('all')
  }
  useScannerWedge(onScan)
  const [bagFor, setBagFor] = useState<string[] | null>(null)
  const [linksFor, setLinksFor] = useState<string[] | null>(null) // bulk payment links
  const [bagView, setBagView] = useState<{ row: Row; bagId: string } | null>(null) // bag pop-up opened from a booking
  const [statusFor, setStatusFor] = useState<Row | null>(null)
  const [payFor, setPayFor] = useState<Row | null>(null)
  const [weighing, setWeighing] = useState<Shipment | null>(null)
  const [editing, setEditing] = useState<Shipment | null>(null)
  const [peek, setPeek] = useState<Shipment | null>(null)
  const [opening, setOpening] = useState(false) // shown while the full booking is being fetched

  // Typing waits 300 ms; every other filter applies at once.
  const [term, setTerm] = useState('')
  const [bagIds, setBagIds] = useState<string[]>([])
  useEffect(() => {
    const t = setTimeout(async () => {
      const v = q.trim().replace(/[%,()"]/g, '')
      let ids: string[] = []
      if (/^bag/i.test(v) && v.length >= 5) {
        const { data } = await supabase.from('bags').select('id').ilike('bag_code', `%${v}%`).limit(20)
        ids = ((data as { id: string }[]) ?? []).map((b) => b.id)
      }
      setBagIds(ids); setTerm(v)
    }, 300)
    return () => clearTimeout(t)
  }, [q])

  /** Query with every filter applied, for a given tab. */
  const build = useCallback((v: View, cols: string) => {
    const inner = v === 'transit' || v === 'ready'
    let qb = supabase.from('shipments').select(inner ? cols.replace('bags(', 'bags!inner(') : cols)
    if (term) {
      const ors = SEARCH_COLS.map((c) => `${c}.ilike.%${c === 'awb_number' ? term.split('-')[0] : term}%`)
      if (bagIds.length) ors.push(`bag_id.in.(${bagIds.join(',')})`)
      // the Active tab needs its own OR, so combine both into one condition
      qb = v === 'open' ? qb.or(`and(or(${ors.join(',')}),or(${tp ? TP_ACTIVE_OR : ACTIVE_OR}))`) : qb.or(ors.join(','))
    } else if (v === 'open') {
      qb = qb.or(tp ? TP_ACTIVE_OR : ACTIVE_OR)
    }
    const [f, t] = dateRange(preset, from, to)
    if (f) qb = qb.gte('booking_date', f)
    if (t) qb = qb.lte('booking_date', t)
    if (status) qb = qb.eq('status', status)
    if (mode) qb = qb.eq('transport_mode', mode)
    if (pay) qb = qb.eq('payment_mode', pay)
    if (inv) qb = qb.eq('invoice_finalized', inv !== 'estimate')
    if (via) qb = qb.eq('booked_via', via)
    if (inv === 'final_due') qb = qb.gt('balance_due', 0).neq('status', 'Cancelled')
    if (inv === 'final_paid') qb = qb.lte('balance_due', 0)
    if (loc) qb = qb.eq('location_id', loc)
    if (origin.pins) qb = qb.in('sender_pincode', origin.pins)
    if (origin.not?.length) qb = qb.not('sender_pincode', 'in', `(${origin.not.join(',')})`)
    qb = qb.eq('is_third_party', tp)
    if (tp && carrierF) qb = qb.eq('third_party_carrier', carrierF)
    if (v === 'notrack') qb = qb.not('status', 'in', TP_DONE)                  // still to be booked with the carrier
    if (v === 'tptransit') qb = qb.eq('status', 'Booked with Carrier')           // handed over: the carrier tracks it
    if (v === 'cancelled') qb = qb.eq('status', 'Cancelled')
    switch (v) {
      case 'nobag': qb = qb.is('bag_id', null).not('status', 'in', OPEN); break
      case 'transit': qb = qb.not('bags.status', 'in', RELEASED); break
      case 'ready': qb = qb.in('bags.status', [ARRIVED]).not('status', 'in', OPEN); break
      case 'review': qb = qb.eq('needs_review', true); break
      case 'due': qb = qb.gt('balance_due', 0).neq('status', 'Cancelled'); if (dueSub) qb = qb.eq('invoice_finalized', dueSub === 'final'); break
      case 'delivered': qb = qb.eq('status', 'Delivered'); break
    }
    return qb
  }, [term, bagIds, preset, from, to, status, mode, pay, inv, loc, tp, carrierF, originKey, dueSub, via]) // eslint-disable-line react-hooks/exhaustive-deps

  // Rows: one light request, no exact count (the tab counts below give the total).
  const seq = useRef(0)
  const load = useCallback(async () => {
    const my = ++seq.current
    const key = JSON.stringify([tp, carrierF, via, view, page, pageSize, sort, term, bagIds, preset, from, to, status, mode, pay, inv, loc, originKey, view === 'due' ? dueSub : ''])
    const hit = listCache.get(key)
    if (hit) { setRows(hit.rows); setHasMore(hit.hasMore); setLoading(false) } else setLoading(true)
    let qb = build(view, LIST_COLS)
    qb = sort === 'amount' ? qb.order('total_amount', { ascending: false }) : qb.order('created_at', { ascending: sort === 'old' }).order('awb_number', { ascending: sort === 'old' })
    const { data, error } = await qb.range(page * pageSize, page * pageSize + pageSize) // one extra row = "is there a next page?"
    if (my !== seq.current) return // a newer request already finished
    if (error) console.error(error)
    const list = (data as unknown as Row[]) ?? []
    if (error) { setLoading(false); return }
    const entry = { rows: list.slice(0, pageSize), hasMore: list.length > pageSize }
    listCache.set(key, entry); lastList = entry
    setHasMore(entry.hasMore); setRows(entry.rows); setLoading(false)
  }, [build, view, page, pageSize, sort, term, bagIds, preset, from, to, status, mode, pay, inv, loc, originKey, dueSub, via])

  // Tab counts: one database call for all tabs; only re-run when the filters change.
  const loadCounts = useCallback(async () => {
    const [f, t] = dateRange(preset, from, to)
    const key = JSON.stringify([tp, carrierF, via, term, preset, from, to, status, mode, pay, inv, loc, originKey])
    const hit = countCache.get(key)
    if (hit) setCounts(hit)
    const { data, error } = await supabase.rpc('shipment_tab_counts', {
      p_search: term || null, p_from: f || null, p_to: t || null, p_status: status || null, p_mode: mode || null,
      p_pay: pay || null, p_final: inv ? inv !== 'estimate' : null, p_due: inv === 'final_due' ? true : inv === 'final_paid' ? false : null, p_via: via || null, p_loc: loc || null, p_third_party: tp, p_carrier: (tp && carrierF) || null,
      p_pins: origin.pins ?? null, p_not_pins: origin.not?.length ? origin.not : null,
    })
    if (!error && data) { countCache.set(key, data as Record<string, number>); lastCounts = data as Record<string, number>; setCounts(data as Record<View, number>) }
  }, [term, preset, from, to, status, mode, pay, inv, loc, tp, carrierF, originKey, via]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { fullCache.clear() }, []) // bookings may have been changed on other pages since
  useEffect(() => { load() }, [load])
  useEffect(() => { loadCounts() }, [loadCounts])
  const reload = () => { listCache.clear(); countCache.clear(); fullCache.clear(); load(); loadCounts() }

  /** After Edit / Weigh: refresh just that row and the counts, instead of reloading the whole list. */
  const refreshOne = async (id: string) => {
    fullCache.delete(id); listCache.clear(); countCache.clear()
    const { data } = await supabase.from('shipments').select(LIST_COLS).eq('id', id).single()
    if (data) setRows((rs) => rs.map((r) => (r.id === id ? (data as unknown as Row) : r)))
    else load() // row not found any more: fall back to a normal reload
    loadCounts()
  }

  // B2B customers behind the bookings on this page (sender or billed), for the code chips
  const [custs, setCusts] = useState<Map<string, CustLite>>(() => new Map(custCache))
  useEffect(() => {
    const ids = [...new Set(rows.flatMap((r) => [r.sender_customer_id, r.billed_customer_id]).filter((x): x is string => !!x && !custCache.has(x)))]
    if (!ids.length) return
    supabase.from('customers').select('id, customer_code, customer_type, name, company').in('id', ids).then(({ data }) => {
      for (const c of (data as CustLite[]) ?? []) custCache.set(c.id, c)
      setCusts(new Map(custCache))
    })
  }, [rows])
  // Bookings with more than one box can be split over bags: which bags hold which boxes.
  const [boxBags, setBoxBags] = useState<Record<string, BagContent[]>>({})
  useEffect(() => {
    // also delivered bookings with boxes still to deliver: their other boxes are still in bags
    const ids = rows.filter((r) => r.pieces > 1 && !r.is_third_party && (!CLOSED_STATUSES.includes(r.status) || boxesLeft(r) > 0)).map((r) => r.id)
    if (!ids.length) { setBoxBags({}); return }
    let live = true
    loadShipmentBags(ids).then((m) => { if (live) setBoxBags(m) })
    return () => { live = false }
  }, [rows])
  const openBag = (s: Row, bagId: string) => setBagView({ row: s, bagId })
  /** The B2B customer a booking belongs to: the sender's account first, else the billed account. */
  const b2bOf = (r: Row): CustLite | null => {
    for (const id of [r.sender_customer_id, r.billed_customer_id]) {
      const c = id ? custs.get(id) : undefined
      if (c && c.customer_type === 'B2B') return c
    }
    return null
  }

  // remember the list as it is now
  const lastFocus = useRef<string | null>(focusId)
  useEffect(() => {
    snap = { view, page, pageSize, sort, q, preset, from, to, status, mode, pay, inv, carrierF, via, dueSub, scrollY: snap?.scrollY ?? 0, focus: lastFocus.current }
  }, [view, page, pageSize, sort, q, preset, from, to, status, mode, pay, inv, carrierF, via, dueSub])
  const restored = useRef(!init)
  useEffect(() => {
    const onScroll = () => { if (snap && restored.current) snap.scrollY = window.scrollY }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  const touch = (id: string) => { lastFocus.current = id; if (snap) snap.focus = id }
  const [glow, setGlow] = useState<string | null>(null)
  useEffect(() => {
    if (restored.current || !rows.length) return
    restored.current = true
    requestAnimationFrame(() => {
      window.scrollTo(0, init?.scrollY ?? 0)
      const el = focusId ? document.querySelector(`[data-row="${focusId}"]`) : null
      if (el) {
        const r = el.getBoundingClientRect()
        if (r.top < 80 || r.bottom > window.innerHeight) el.scrollIntoView({ block: 'center' })
        setGlow(focusId); setTimeout(() => setGlow(null), 2200)
      }
    })
  }, [rows]) // eslint-disable-line react-hooks/exhaustive-deps

  const count = (view === 'due' && dueSub ? counts[dueSub === 'final' ? 'due_final' as View : 'due_estimate' as View] : counts[view]) ?? (page * pageSize + rows.length + (hasMore ? 1 : 0))
  useEffect(() => { if (view !== 'due' && dueSub) setDueSub('') }, [view]) // eslint-disable-line react-hooks/exhaustive-deps
  const firstReset = useRef(true)
  useEffect(() => { if (firstReset.current) { firstReset.current = false; return } setPage(0); setSelected([]) }, [view, term, preset, from, to, status, mode, pay, inv, loc, pageSize, tp, carrierF, originKey, dueSub, via])
  // Switching side: keep the tab only if it exists on the other side too.
  useEffect(() => { if (!views.some((v) => v.key === view)) setView('open'); if (!tp) setCarrierF('') }, [tp]) // eslint-disable-line react-hooks/exhaustive-deps

  const filterCount = [status, mode, pay, inv, loc, via].filter(Boolean).length
  /** Same filter fields in the desktop popover and the phone sheet. */
  const FilterFields = () => (
    <>
      <Sel label="Status" value={status} onChange={setStatus} options={STATUSES} />
      <Sel label="Transport" value={mode} onChange={setMode} options={MODES} />
      <Sel label="Payment mode" value={pay} onChange={setPay} options={PAYMENT_MODES} />
      <Sel label="Invoice" value={inv} onChange={(v) => setInv(v as typeof inv)} options={['final_due', 'final_paid', 'final', 'estimate']} names={INV_NAMES} />
      <Sel label="Booked by" value={via} onChange={(v) => setVia(v as typeof via)} options={['web', 'staff']} names={{ web: 'Customer, online', staff: 'Our staff' }} />
      {tp && <Sel label="Carrier" value={carrierF} onChange={setCarrierF} options={CARRIER_LIST} />}
    </>
  )
  const clearFilters = () => { setStatus(''); setMode(''); setPay(''); setInv(''); setLoc(''); setCarrierF(''); setVia('') }
  const clearAll = () => { clearFilters(); setQ(''); setPreset('all'); setView('all') }

  const printSel = (doc: string) => window.open(`/shipments/print?doc=${doc}&ids=${selected.join(',')}`, '_blank')
  const [flash, setFlash] = useState('')
  // Deleting needs the delete code (checked in the database, migration 037).
  const [deleteAsk, setDeleteAsk] = useState<{ ids: string[]; awbs: string[] } | null>(null)
  function deleteSel() {
    const known = rows.filter((r) => selected.includes(r.id))
    const awbs = known.map((r) => r.awb_number)
    if (known.length < selected.length) awbs.push(`+${selected.length - known.length} on other pages`)
    setDeleteAsk({ ids: [...selected], awbs })
  }

  async function exportCsv() {
    const { data } = await build(view, '*, bags(bag_code, status), shipment_events(*)').order('created_at', { ascending: false }).limit(5000)
    const list = (data as unknown as Row[]) ?? []
    const cols = ['awb_number', 'invoice_number', 'booking_date', 'status', 'sender_name', 'sender_company', 'sender_phone', 'sender_city', 'sender_pincode', 'receiver_name', 'receiver_phone', 'receiver_city',
      'receiver_pincode', 'transport_mode', 'payment_mode', 'pieces', 'actual_weight', 'chargeable_weight', 'total_amount', 'paid_amount', 'balance_due', 'invoice_finalized'] as const
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csv = [[...cols, 'bag_code', 'bag_status', 'boxes_left'].join(','),
      ...list.map((r) => [...cols.map((c) => esc(c === 'status' && atWarehouse(r) ? 'At Warehouse' : r[c])), esc(r.bags?.bag_code), esc(r.bags?.status), esc(boxesLeft(r))].join(','))].join('\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    a.download = `shipments-${view}-${iso(new Date())}.csv`
    a.click()
  }

  const pages = Math.max(page + 1 + (hasMore ? 1 : 0), Math.ceil(count / pageSize))
  const allOnPage = rows.length > 0 && rows.every((r) => selected.includes(r.id))
  const toggle = (id: string) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  const toggleAll = () => setSelected(allOnPage ? selected.filter((id) => !rows.some((r) => r.id === id)) : [...new Set([...selected, ...rows.map((r) => r.id)])])
  const canEdit = hasJob('booking', 'accounts', 'quick_booking')
  const canStatus = hasJob('operations')
  const canBag = hasJob('operations', 'booking') && !tp // third-party bookings never go in our bags
  const canPay = hasJob('accounts', 'booking', 'operations', 'quick_booking')
  /** Open the quick view when a row is clicked, unless a control inside it was clicked. */
  const rowClick = (e: React.MouseEvent, s: Row) => { if (!(e.target as HTMLElement).closest('button, a, input, select, label')) setPeek(s) }

  /**
   * The list holds only some columns; edit and weigh need the whole booking.
   * If it was already prefetched (hover / touch) this resolves at once; otherwise a small
   * "Opening…" pill shows so the click never feels dead.
   */
  const full = async (s: Row, then: (x: Shipment) => void) => {
    setOpening(true)
    const data = await fetchFull(s.id)
    setOpening(false)
    if (data) then(data)
    else alert('Could not load this booking. Check your connection and try again.')
  }
  const act = {
    status: (s: Row) => setStatusFor(s),
    pay: (s: Row) => setPayFor(s),
    bag: (s: Row) => setBagFor([s.id]),
    weigh: (s: Row) => full(s, setWeighing),
    // The edit modal's form loads the full booking itself, and the list already has every field the modal header shows,
    // so open it at once instead of fetching the row twice.
    edit: (s: Row) => setEditing(s as unknown as Shipment),
    peek: (s: Row) => setPeek(s),
    prefetch: (s: Row) => { void fetchFull(s.id) },
    track: (s: Row) => setTrackFor(s),
    viewBag: (s: Row) => { if (s.bag_id) setBagView({ row: s, bagId: s.bag_id }) },
    copyLink: (s: Row) => { void copyPayMessage(s) },
  }

  /** Copy the customer's payment message (pay link, UPI QR page, invoice PDF). No open link yet → open Payment to create one. */
  async function copyPayMessage(s: Row) {
    if (!s.invoice_finalized) {
      setFlash(`${s.awb_number}: the invoice is still an estimate. Weigh & finalize it, then copy the payment message.`)
      if (canEdit) full(s, setWeighing)
      return
    }
    const [link, tok, co] = await Promise.all([
      latestPayLink(s.id),
      supabase.from('shipments').select('public_token').eq('id', s.id).maybeSingle(),
      coName ? Promise.resolve(null) : supabase.from('company_settings').select('company_name').eq('id', 1).maybeSingle(),
    ])
    if (co) coName = (co.data as { company_name?: string } | null)?.company_name ?? ''
    if (!link || !LINK_OPEN(link)) {
      setFlash(`${s.awb_number}: no payment link yet. Create one here, then copy.`); setPayFor(s)
      return
    }
    const toPay = s.payment_mode === 'To Pay'
    const token = (tok.data as { public_token?: string } | null)?.public_token
    const msg = payMessage({
      company: coName || 'Mateng', name: link.customer_name || s.billing_name || (toPay ? s.receiver_name : s.sender_name) || '',
      awb: s.awb_number, invoice: s.invoice_number, amount: link.amount - Number(link.amount_paid ?? 0) || link.amount, payUrl: link.short_url,
      qrPage: link.qr_image_url && link.qr_status !== 'closed' ? payPageUrl(link.id) : null,
      invoiceUrl: token ? publicInvoiceUrl(token) : null, carrier: msgCarrier(s),
    })
    try { await navigator.clipboard.writeText(msg) } catch { window.prompt('Copy the payment message:', msg); return }
    setFlash(`Payment message for ${s.awb_number} copied: paste it in WhatsApp.`)
    setTimeout(() => setFlash((f) => (f.startsWith('Payment message for') ? '' : f)), 3500)
  }
  const perms = { canEdit, canStatus, canBag, canPay }

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      {/* ── header ── */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2">Shipments{tp && <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-semibold text-white">Third party</span>}</h1>
          <p className="truncate text-sm text-slate-500">{(views.find((v) => v.key === view) ?? views[0]).hint} · {count.toLocaleString('en-IN')}</p>
        </div>
        <div className="flex gap-2">
          {hasJob('booking', 'quick_booking') && <Link to="/quick-booking" className="btn-ghost" title="Quick booking"><Zap size={16} /> <span className="hidden sm:inline">Quick booking</span></Link>}
          {hasJob('booking') && <Link to="/shipments/new" className="btn-primary" title="New booking"><Plus size={16} /> <span className="hidden sm:inline">New booking</span><span className="sm:hidden">New</span></Link>}
        </div>
      </div>

      {/* ── origin: bookings by sender PIN, one location at a time ── */}
      {(myLocations.length > 1 || fullAccess) && myLocations.length > 0 && (
        <div className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
          <span className="shrink-0 text-xs font-semibold uppercase tracking-wide text-slate-400">From</span>
          <div className="inline-flex shrink-0 rounded-xl bg-white p-1 ring-1 ring-slate-200">
            {fullAccess && (
              <button onClick={() => setOriginMode('all')} title="Bookings from every origin together"
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ${mode0 === 'all' ? 'bg-ink text-white' : 'text-slate-600 hover:bg-slate-50'}`}>All shipments</button>
            )}
            {myLocations.map((l) => {
              const on = mode0 === 'loc' && currentLocation?.id === l.id
              const pins = pinsOf(l)
              return (
                <button key={l.id} onClick={() => { setOriginMode('loc'); setCurrentLocationId(l.id) }} title={`Bookings with sender PIN ${pins.join(', ')}`}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ${on ? 'bg-ink text-white' : 'text-slate-600 hover:bg-slate-50'}`}>
                  <MapPin size={14} className={on ? 'text-white/70' : 'text-slate-400'} />{l.name}
                  <span className={`font-mono text-xs ${on ? 'text-white/70' : 'text-slate-400'}`}>{l.pincode}{pins.length > 1 && ` +${pins.length - 1}`}</span>
                </button>
              )
            })}
            {fullAccess && (
              <button onClick={() => setOriginMode('other')} title="Bookings whose sender PIN no location covers"
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ${otherOrigin ? 'bg-amber-500 text-white' : 'text-slate-500 hover:bg-slate-50'}`}>Other PINs</button>
            )}
          </div>
        </div>
      )}

      {/* ── tabs (pills) ── */}
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] sm:mx-0 sm:px-0">
        {views.map((v) => {
          const n = counts[v.key]
          const alert = (v.key === 'due' || v.key === 'review' || v.key === 'nobag' || v.key === 'notrack') && !!n && view !== v.key
          return (
            <button key={v.key} onClick={() => setView(v.key)} title={v.hint}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition ${view === v.key ? (tp ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-brand-600 text-white ring-brand-600') : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300'}`}>
              {v.label}
              <span className={`min-w-5 rounded-full px-1.5 text-center text-xs tabular-nums ${view === v.key ? 'bg-white/20 text-white' : alert ? (v.key === 'due' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800') : 'text-slate-400'}`}>
                {n ?? '·'}
              </span>
            </button>
          )
        })}
      </div>

      {/* ── Payment due: split by invoice ── */}
      {view === 'due' && (
        <div className="-mt-1 flex flex-wrap items-center gap-1.5 text-sm">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Invoice</span>
          {([['', 'All due', counts.due], ['final', 'Final invoice', counts['due_final' as View]], ['estimate', 'Not finalized', counts['due_estimate' as View]]] as const).map(([k, label, n]) => (
            <button key={k || 'all'} onClick={() => setDueSub(k)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1 font-medium ring-1 transition ${dueSub === k ? 'bg-rose-600 text-white ring-rose-600' : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300'}`}>
              {label}<span className={`text-xs tabular-nums ${dueSub === k ? 'text-white/80' : 'text-slate-400'}`}>{n ?? '·'}</span>
            </button>
          ))}
          {dueSub === 'final' && <span className="text-xs text-slate-500">Tick bookings → <b>Payment links</b> to send links + UPI QR.</span>}
          {dueSub === 'estimate' && <span className="text-xs text-slate-500">Weigh &amp; finalize these before asking for payment.</span>}
        </div>
      )}

      {/* ── toolbar ── */}
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-10 pr-20" placeholder="Search AWB, name, phone, city, PIN, bag…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center">
            {q && <button className="rounded-lg p-1.5 text-slate-400 hover:text-ink" onClick={() => setQ('')} title="Clear"><X size={16} /></button>}
            <button className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-brand-600" onClick={() => setScanning(true)} title="Scan a barcode (camera). A USB scanner works anywhere on this page."><ScanLine size={18} /></button>
          </div>
        </div>
        {/* desktop controls */}
        <div className="hidden items-center gap-2 lg:flex">
          <select className="input w-auto" value={preset} onChange={(e) => setPreset(e.target.value as DatePreset)}>
            {(Object.keys(DATE_LABEL) as DatePreset[]).map((p) => <option key={p} value={p}>{DATE_LABEL[p]}</option>)}
          </select>
          {preset === 'custom' && (
            <div className="flex items-center gap-1">
              <input className="input w-auto" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              <span className="text-slate-400">–</span>
              <input className="input w-auto" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
          )}
          <Pop width="w-72" button={(open) => (
            <button className={`btn-ghost ${filterCount ? 'border-brand-500 text-brand-700' : ''}`}>
              <SlidersHorizontal size={16} /> Filters{filterCount ? ` · ${filterCount}` : ''} <ChevronDown size={14} className={open ? 'rotate-180' : ''} />
            </button>
          )}>
            <div className="space-y-2.5 p-3">
              <FilterFields />
              <div className="flex justify-between pt-1">
                <button className="text-xs text-slate-500 hover:text-ink" onClick={clearFilters}>Reset</button>
                <button data-close className="btn-primary btn-sm">Done</button>
              </div>
            </div>
          </Pop>
          <select className="input w-auto" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="new">Newest</option><option value="old">Oldest</option><option value="amount">Highest amount</option>
          </select>
          {hasJob('reports', 'accounts') && <button className="btn-ghost px-3" onClick={exportCsv} title="Download these results as CSV"><Download size={16} /></button>}
        </div>
        {/* phone controls */}
        <button className={`btn-ghost relative shrink-0 px-3 lg:hidden ${filterCount || preset !== 'all' ? 'border-brand-500 text-brand-700' : ''}`} onClick={() => setSheet(true)} title="Filters">
          <SlidersHorizontal size={18} />
          {(filterCount + (preset !== 'all' ? 1 : 0)) > 0 && <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-brand-600 px-1 text-[11px] font-semibold text-white">{filterCount + (preset !== 'all' ? 1 : 0)}</span>}
        </button>
        {canBag && (
          <button className={`btn-ghost shrink-0 px-3 lg:hidden ${selectMode ? 'border-brand-500 bg-brand-50 text-brand-700' : ''}`} onClick={() => { setSelectMode(!selectMode); setSelected([]) }} title="Select bookings">
            <CheckSquare size={18} />
          </button>
        )}
      </div>

      {/* ── active filters as removable chips ── */}
      {(preset !== 'all' || filterCount > 0) && (
        <div className="-mt-2 flex flex-wrap items-center gap-1.5">
          {preset !== 'all' && <Chip onClear={() => setPreset('all')}>{preset === 'custom' ? `${from || '…'} – ${to || '…'}` : DATE_LABEL[preset]}</Chip>}
          {status && <Chip onClear={() => setStatus('')}>{status}</Chip>}
          {mode && <Chip onClear={() => setMode('')}>{mode}</Chip>}
          {pay && <Chip onClear={() => setPay('')}>{pay}</Chip>}
          {via && <Chip onClear={() => setVia('')}>{via === 'web' ? 'Booked online' : 'Booked by staff'}</Chip>}
          {inv && <Chip onClear={() => setInv('')}>{INV_NAMES[inv]}</Chip>}
          {loc && <Chip onClear={() => setLoc('')}>{myLocations.find((l) => l.id === loc)?.name ?? 'Location'}</Chip>}
          <button className="px-1 text-xs text-slate-500 hover:text-ink" onClick={() => { clearFilters(); setPreset('all') }}>Clear all</button>
        </div>
      )}

      {flash && <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">✓ {flash}<button onClick={() => setFlash('')}><X size={16} /></button></div>}
      {/* ── selection bar ── */}
      {selected.length > 0 && (
        <div className="fixed inset-x-3 bottom-20 z-40 flex flex-wrap items-center gap-2 rounded-2xl bg-ink px-4 py-3 text-sm text-white shadow-2xl lg:sticky lg:inset-x-auto lg:bottom-auto lg:top-20 lg:rounded-xl lg:py-2.5">
          <b>{selected.length} selected</b>
          {canBag && <button className="flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 hover:bg-white/25" onClick={() => setBagFor(selected)}><Package size={15} /> <span className="hidden sm:inline">Add to</span> bag</button>}
          {hasJob('accounts', 'booking', 'quick_booking') && <button className="flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 hover:bg-white/25" onClick={() => setLinksFor(selected)} title="Create Razorpay payment links + UPI QR"><Link2 size={15} /> <span className="hidden sm:inline">Payment</span> links</button>}
          <button className="flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 hover:bg-white/25" onClick={() => printSel('labels')} title="Print box labels"><Tag size={15} /> Labels</button>
          <button className="flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 hover:bg-white/25" onClick={() => printSel('invoices')} title="Print tax invoices (receipts for bookings not finalized)"><FileText size={15} /> Invoices</button>
          <button className="flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 hover:bg-white/25" onClick={() => printSel('receipts')} title="Print booking receipts"><Receipt size={15} /> Receipts</button>
          {hasJob('admin') && <button className="flex items-center gap-1.5 rounded-lg bg-rose-500 px-3 py-1.5 hover:bg-rose-600 disabled:opacity-50" onClick={deleteSel}><Trash2 size={15} /> Delete</button>}
          <button className="ml-auto text-slate-300 hover:text-white" onClick={() => { setSelected([]); setSelectMode(false) }}>Cancel</button>
        </div>
      )}

      {/* ── list ── */}
      <div className="card overflow-hidden">
        {/* desktop table */}
        <table className="hidden w-full lg:table">
          <thead className="border-b border-slate-200 bg-slate-50/70">
            <tr className="text-left text-xs font-medium text-slate-500">
              <th className="w-10 py-3 pl-4"><input type="checkbox" checked={allOnPage} onChange={toggleAll} /></th>
              <th className="px-3 py-3">Booking</th>
              <th className="px-3 py-3">Sender</th>
              <th className="px-3 py-3">Receiver · route</th>
              <th className="px-3 py-3">{tp ? 'Carrier · tracking ID' : 'Bag'}</th>
              <th className="px-3 py-3">Status</th>
              <th className="px-3 py-3">Payment</th>
              <th className="w-28 py-3 pr-4" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((s) => (
              <tr key={s.id} data-row={s.id} onClickCapture={() => touch(s.id)} onClick={(e) => rowClick(e, s)}
                className={`cursor-pointer transition hover:bg-slate-50 ${selected.includes(s.id) ? 'bg-brand-50/50' : ''} ${glow === s.id ? 'bg-amber-50 ring-2 ring-inset ring-amber-300' : ''} ${loading ? 'opacity-60' : ''}`}>
                <td className="py-3.5 pl-4 align-top"><input type="checkbox" className="mt-1" checked={selected.includes(s.id)} onChange={() => toggle(s.id)} /></td>
                <td className="px-3 py-3.5 align-top"><BookingCell s={s} /></td>
                <td className="px-3 py-3.5 align-top"><SenderCell s={s} cust={b2bOf(s)} /></td>
                <td className="px-3 py-3.5 align-top"><RouteCell s={s} /></td>
                <td className="px-3 py-3.5 align-top">{tp ? <CarrierCell s={s} canEdit={canEdit} onEdit={() => act.track(s)} /> : <BagCell s={s} canBag={canBag} split={boxBags[s.id]} onOpen={(id) => openBag(s, id)} onBag={() => act.bag(s)} onView={() => act.viewBag(s)} />}</td>
                <td className="px-3 py-3.5 align-top"><StatusCell s={s} can={canStatus} onClick={() => act.status(s)} /></td>
                <td className="px-3 py-3.5 align-top"><PayCell s={s} can={canPay} canEdit={canEdit} onPay={() => act.pay(s)} onWeigh={() => act.weigh(s)} onPrefetch={() => act.prefetch(s)} /></td>
                <td className="py-3.5 pr-4 align-top"><Actions s={s} act={act} perms={perms} /></td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* phones / tablets: one card per booking */}
        <ul className="divide-y divide-slate-100 lg:hidden">
          {rows.map((s) => <MobileCard key={s.id} cust={b2bOf(s)} split={boxBags[s.id]} onOpenBag={(id) => openBag(s, id)} flash={glow === s.id} onTouch={() => touch(s.id)} s={s} selected={selected.includes(s.id)} selecting={selectMode} onToggle={() => toggle(s.id)}
            onOpen={(e) => (selectMode ? toggle(s.id) : rowClick(e, s))} act={act} perms={perms} />)}
        </ul>

        {loading && !rows.length && (
          <div className="divide-y divide-slate-100" aria-label="Loading">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex animate-pulse items-center gap-4 px-4 py-4">
                <div className="h-4 w-28 rounded bg-slate-100" /><div className="h-4 flex-1 rounded bg-slate-100" />
                <div className="hidden h-4 w-24 rounded bg-slate-100 sm:block" /><div className="h-6 w-20 rounded-full bg-slate-100" />
              </div>
            ))}
          </div>
        )}
        {!loading && !rows.length && (
          <div className="p-14 text-center">
            <Package size={36} className="mx-auto text-slate-300" />
            <div className="mt-3 font-medium">Nothing here</div>
            <div className="text-sm text-slate-500">No bookings match this tab and these filters.</div>
            {(q || filterCount > 0 || preset !== 'all' || view !== 'open') && <button className="mt-3 text-sm text-brand-600 hover:underline" onClick={clearAll}>Show all bookings</button>}
          </div>
        )}

        {/* pagination */}
        {count > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
            <div className="flex items-center gap-2">
              <span>{page * pageSize + 1}–{Math.min(count, (page + 1) * pageSize)} of {count.toLocaleString('en-IN')}</span>
              <select className="input h-8 w-auto py-0" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>{[25, 50, 100].map((n) => <option key={n} value={n}>{n} / page</option>)}</select>
            </div>
            <div className="flex items-center gap-1">
              <button className={iconBtn} disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={18} /></button>
              <span className="px-2 tabular-nums">{page + 1} / {pages}</span>
              <button className={iconBtn} disabled={!hasMore} onClick={() => setPage(page + 1)}><ChevronRight size={18} /></button>
            </div>
          </div>
        )}
      </div>

      {/* "Opening…" pill while the full booking loads */}
      {opening && (
        <div className="pointer-events-none fixed inset-x-0 top-4 z-[60] flex justify-center">
          <div className="flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-medium text-white shadow-xl">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" /> Opening…
          </div>
        </div>
      )}

      {/* phone filters sheet */}
      {sheet && (
        <div className="fixed inset-0 z-50 flex items-end bg-slate-900/40 lg:hidden" onClick={() => setSheet(false)}>
          <div className="max-h-[85vh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-slate-200" />
            <div className="mb-4 flex items-center justify-between"><h3 className="text-lg font-semibold">Filter & sort</h3>
              <button className="text-sm text-slate-500" onClick={() => { clearFilters(); setPreset('all'); setSort('new') }}>Reset</button></div>
            <div className="space-y-3">
              <div>
                <span className="label">Booked</span>
                <div className="flex flex-wrap gap-1.5">
                  {(Object.keys(DATE_LABEL) as DatePreset[]).map((p) => (
                    <button key={p} onClick={() => setPreset(p)} className={`rounded-full px-3 py-1.5 text-sm ring-1 ${preset === p ? 'bg-brand-600 text-white ring-brand-600' : 'text-slate-600 ring-slate-200'}`}>{DATE_LABEL[p].replace('…', '')}</button>
                  ))}
                </div>
                {preset === 'custom' && (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                    <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
                  </div>
                )}
              </div>
              <FilterFields />
              <Sel label="Sort" value={sort} onChange={(v) => setSort((v || 'new') as typeof sort)} options={['new', 'old', 'amount']} names={{ new: 'Newest first', old: 'Oldest first', amount: 'Highest amount' }} />
            </div>
            <div className="mt-5 flex gap-2">
              {hasJob('reports', 'accounts') && <button className="btn-ghost" onClick={exportCsv}><Download size={16} /> CSV</button>}
              <button className="btn-primary flex-1" onClick={() => setSheet(false)}>Show {count.toLocaleString('en-IN')} bookings</button>
            </div>
          </div>
        </div>
      )}
      {scanning && <CameraScanner title="Scan AWB or bag tag" hint="Point the camera at the barcode on a box label, receipt, invoice or bag tag" onCode={(code) => { setScanning(false); onScan(code) }} onClose={() => setScanning(false)} />}
      {linksFor && <BulkPayLinks ids={linksFor} onClose={() => setLinksFor(null)} onDone={() => { setLinksFor(null); reload() }} />}
      {bagView && (
        <BagDrawer key={bagView.bagId} bagId={bagView.bagId} from={{ id: bagView.row.id, awb: bagView.row.awb_number }}
          locName={(id) => myLocations.find((l) => l.id === id)?.name ?? ''}
          onClose={() => setBagView(null)} onChanged={reload} />
      )}
      {deleteAsk && <DeleteCodeModal ids={deleteAsk.ids} awbs={deleteAsk.awbs} onClose={() => setDeleteAsk(null)}
        onDeleted={(n) => { setDeleteAsk(null); setFlash(`${n} booking(s) deleted.`); setSelected([]); setSelectMode(false); reload() }} />}
      {bagFor && <BulkBagModal ids={bagFor} rows={rows} onClose={() => setBagFor(null)} onDone={() => { setBagFor(null); setSelected([]); reload() }} />}
      {trackFor && <TrackingModal s={trackFor} onClose={() => setTrackFor(null)} onSaved={() => { setTrackFor(null); reload() }} />}
      {peek && <QuickView id={peek.id} awb={peek.awb_number} onClose={() => setPeek(null)} onChanged={reload} />}
      {editing && <EditShipmentModal s={editing} onClose={() => setEditing(null)} onSaved={() => { const id = editing.id; setEditing(null); refreshOne(id) }} />}
      {weighing && <WeighModal s={weighing} onClose={() => setWeighing(null)} onSaved={() => { const id = weighing.id; setWeighing(null); refreshOne(id) }} />}
      {payFor && <PaymentPanel s={payFor} onClose={() => setPayFor(null)} onSaved={() => { setPayFor(null); reload() }} />}
      {statusFor && (() => {
        const g = statusGate(statusFor)
        return (
          <StatusModal shipmentId={statusFor.id} awb={statusFor.awb_number} current={statusFor.status}
            allowed={g.allowed} note={g.kind === 'prebag' ? g.reason : undefined}
            onClose={() => setStatusFor(null)} onSaved={() => { setStatusFor(null); reload() }} />
        )
      })()}
    </div>
  )
}

// ───────── cells ─────────

function BookingCell({ s }: { s: Row }) {
  return (
    <div>
      <div className="font-mono text-[15px] font-semibold tracking-tight">{s.awb_number}</div>
      <div className="mt-0.5 whitespace-nowrap text-xs text-slate-500" title={`${s.transport_mode} · ${s.service_type}`}>{fmtDate(s.booking_date)} · {s.pieces} box{s.pieces > 1 ? 'es' : ''} · {s.invoice_finalized ? s.chargeable_weight : s.actual_weight} kg</div>
      {(s.needs_review || s.pickup_required || s.payment_mode === 'COD') && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {s.booked_via === 'web' && <Tagx tone="bg-sky-100 text-sky-800"><Globe size={11} className="-mt-0.5 mr-0.5 inline" />Booked online</Tagx>}
          {s.needs_review && <Tagx tone="bg-amber-100 text-amber-800">Needs details</Tagx>}
          {s.pickup_required && <Tagx tone="bg-sky-50 text-sky-700">Pickup</Tagx>}
          {s.payment_mode === 'COD' && <Tagx tone="bg-violet-50 text-violet-700">COD {inr(s.cod_amount)}</Tagx>}
        </div>
      )}
    </div>
  )
}
const Tagx = ({ tone, children }: { tone: string; children: React.ReactNode }) => <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${tone}`}>{children}</span>

/** Small "B2B · CODE" chip that opens the customer's page. */
function CustChip({ c, small = false }: { c: CustLite; small?: boolean }) {
  return (
    <Link to={`/customers/${c.id}`} onClick={(e) => e.stopPropagation()} title={`${c.company || c.name}: open customer account`}
      className={`inline-flex shrink-0 items-center gap-1 rounded bg-violet-50 font-semibold text-violet-700 ring-1 ring-violet-100 hover:bg-violet-100 ${small ? 'px-1 py-px text-[10px]' : 'px-1.5 py-0.5 text-[11px]'}`}>
      B2B{c.customer_code && <span className="font-mono">· {c.customer_code}</span>}
    </Link>
  )
}

function SenderCell({ s, cust }: { s: Row; cust: CustLite | null }) {
  return (
    <div className="min-w-[160px] max-w-[220px] text-sm">
      <div className="flex items-center gap-1.5">
        {cust
          ? <Link to={`/customers/${cust.id}`} onClick={(e) => e.stopPropagation()} className="truncate font-semibold leading-snug text-ink hover:text-violet-700 hover:underline">{s.sender_company || s.sender_name}</Link>
          : <span className="truncate font-semibold leading-snug text-ink">{s.sender_company || s.sender_name}</span>}
      </div>
      {s.sender_company && <div className="truncate text-xs text-slate-600">{s.sender_name}</div>}
      <div className="text-xs text-slate-600">{s.sender_phone}</div>
      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
        <span className="truncate">{s.sender_city || '—'}{s.sender_pincode && <span className="text-slate-400"> {s.sender_pincode}</span>}</span>
        {cust && <CustChip c={cust} small />}
      </div>
    </div>
  )
}

function RouteCell({ s }: { s: Row }) {
  return (
    <div className="min-w-[180px] text-sm">
      <div className="font-bold leading-snug text-ink">{s.receiver_name}</div>
      <div className="font-bold leading-snug text-ink">{s.receiver_phone}</div>
      <div className="mt-0.5 text-xs text-slate-500">
        <span title={`From ${s.sender_name} · ${s.sender_phone}`}>{s.sender_city || '—'}</span>
        <span className="mx-1 text-slate-300">→</span>{s.receiver_city} <span className="text-slate-400">{s.receiver_pincode}</span>
      </div>
    </div>
  )
}

function CarrierCell({ s, canEdit, onEdit }: { s: Row; canEdit: boolean; onEdit: () => void }) {
  if (s.third_party_awb) {
    return (
      <div className="inline-flex items-start gap-1">
        <div className="flex flex-col">
          <span className="text-xs font-medium text-indigo-700">{s.third_party_carrier || 'Carrier'}</span>
          <span className="font-mono text-xs font-semibold">{s.third_party_awb}</span>
        </div>
        {canEdit && <button onClick={onEdit} title="Change tracking ID" className="rounded p-0.5 text-slate-400 hover:bg-indigo-50 hover:text-indigo-700"><Pencil size={12} /></button>}
      </div>
    )
  }
  return canEdit && !CLOSED_STATUSES.includes(s.status)
    ? <button onClick={onEdit} className="inline-flex items-center gap-1 rounded-lg border border-dashed border-indigo-300 px-2 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50"><Plus size={12} /> Tracking ID</button>
    : <span className="text-xs text-slate-400">{s.third_party_carrier || '—'}</span>
}

/** Enter / change the carrier and its tracking ID for a third-party booking. */
function TrackingModal({ s, onClose, onSaved }: { s: Row; onClose: () => void; onSaved: () => void }) {
  const [carrier, setCarrier] = useState(s.third_party_carrier || 'India Post')
  const [no, setNo] = useState(s.third_party_awb ?? '')
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    const awb = no.trim().toUpperCase() || null
    const { error } = await supabase.from('shipments').update({
      third_party_carrier: carrier, third_party_awb: awb, third_party_url: carrierTrackUrl(carrier, awb),
      carrier_booked_on: awb ? new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10) : null,
    }).eq('id', s.id)
    setBusy(false); if (error) setError(error.message); else onSaved()
  }
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" onClick={onClose}>
      <form onSubmit={save} className="w-full space-y-4 rounded-t-2xl bg-white p-5 shadow-2xl sm:max-w-md sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div>
          <h3 className="text-lg font-semibold">Carrier tracking ID</h3>
          <p className="text-sm text-slate-500"><b className="text-ink">{s.receiver_name}</b> · <span className="font-mono">{s.awb_number}</span> · {s.receiver_city} {s.receiver_pincode}</p>
        </div>
        <label className="block"><span className="label">Carrier</span>
          <select className="input" value={carrier} onChange={(e) => setCarrier(e.target.value)}>{[...new Set([carrier, ...CARRIER_LIST])].map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="block"><span className="label">{carrier} tracking / consignment no.</span>
          <input className="input font-mono text-lg uppercase placeholder:font-sans placeholder:normal-case" autoFocus value={no} onChange={(e) => setNo(e.target.value)} placeholder="e.g. EE123456789IN" /></label>
        <p className="text-xs text-slate-500">Printed on the invoice, receipt and labels, and customers can track with it on the tracking page.</p>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn bg-indigo-600 text-white hover:bg-indigo-700" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  )
}

function BagCell({ s, canBag, split, onOpen, onBag, onView }: {
  s: Row; canBag: boolean; split?: BagContent[]; onOpen: (bagId: string) => void; onBag: () => void; onView: () => void
}) {
  // Boxes of this booking are in different bags (or only some are bagged): one line per bag.
  if (isSplit(split, s.pieces)) {
    const bagged = split!.reduce((a, c) => a + c.boxes, 0)
    const total = Math.max(s.pieces, split![0].total_boxes)
    return (
      <div className="space-y-1">
        {split!.map((c) => {
          const done = allDelivered(c)
          const arrivedBag = BAG_RELEASED.includes(c.bag_status) || c.bag_status === 'Closed'
          const someDone = !done && !!c.delivered_nos?.length
          return (
            <button key={c.bag_id} type="button" onClick={(e) => { e.stopPropagation(); onOpen(c.bag_id) }}
              title={done ? 'Delivered: can\'t be changed' : 'Open bag'} className={`group flex flex-col rounded-md text-left ${done ? 'bg-slate-100 px-1.5 py-0.5 opacity-70' : ''}`}>
              <span className={`font-mono text-xs font-semibold group-hover:underline ${done ? 'text-slate-400 line-through' : 'text-violet-700'}`}>{c.bag_code}</span>
              <span className="text-[11px] text-slate-500">{boxesText(c)} · {done
                ? <b className="font-semibold text-slate-500">Delivered</b>
                : arrivedBag ? <b className="font-semibold text-emerald-700">Arrived</b> : c.bag_status}
                {someDone && <> · box {c.delivered_nos!.join(', ')} delivered</>}</span>
            </button>
          )
        })}
        {bagged < total && <div className="text-[11px] font-medium text-amber-700">{total - bagged} box{total - bagged > 1 ? 'es' : ''} not in a bag</div>}
        {canBag && (!CLOSED_STATUSES.includes(s.status) || (s.status === 'Delivered' && bagged < total)) && <button onClick={(e) => { e.stopPropagation(); onBag() }} className="inline-flex items-center gap-1 rounded-md border border-dashed border-violet-300 px-1.5 py-0.5 text-[11px] text-violet-700 hover:bg-violet-50">
          {bagged < total ? <><Plus size={11} /> Bag the rest</> : <><Pencil size={11} /> Change boxes</>}</button>}
      </div>
    )
  }
  // Every box delivered: the bag line is greyed out and can't be changed (1-box bookings too).
  if (s.bags && s.status === 'Delivered' && boxesLeft(s) === 0) {
    return (
      <button type="button" onClick={(e) => { e.stopPropagation(); onView() }} title="Delivered: can't be changed. Click to open the bag."
        className="group inline-flex flex-col rounded-md bg-slate-100 px-1.5 py-0.5 text-left opacity-70">
        <span className="font-mono text-xs font-semibold text-slate-400 line-through group-hover:underline">{s.bags.bag_code}</span>
        <span className="text-[11px] font-semibold text-slate-500">Delivered</span>
      </button>
    )
  }
  if (s.bags) {
    const changeable = canBag && s.bags.status === 'Open'
    return (
      <div className="inline-flex items-start gap-1">
        <button type="button" onClick={(e) => { e.stopPropagation(); onView() }} title="Open bag" className="group inline-flex flex-col text-left">
          <span className="font-mono text-xs font-semibold text-violet-700 group-hover:underline">{s.bags.bag_code}</span>
          <span className="text-[11px] text-slate-500">{s.bags.status}</span>
        </button>
        {changeable && <button onClick={onBag} title="Change bag" className="rounded p-0.5 text-slate-400 hover:bg-violet-50 hover:text-violet-700"><Pencil size={12} /></button>}
      </div>
    )
  }
  if (CLOSED_STATUSES.includes(s.status)) return <span className="text-xs text-slate-300">—</span>
  return canBag
    ? <button onClick={onBag} className="inline-flex items-center gap-1 rounded-md border border-dashed border-slate-300 px-2 py-1 text-xs text-slate-500 hover:border-brand-500 hover:text-brand-600"><Plus size={12} /> Bag</button>
    : <span className="text-xs text-slate-400">Not bagged</span>
}

/** The status pill used in the list, on desktop and phones. */
function ShipStatus({ s }: { s: Row }) {
  return atWarehouse(s)
    ? <span className="inline-flex items-center whitespace-nowrap rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700 ring-1 ring-indigo-200">At Warehouse</span>
    : <StatusBadge status={s.status} />
}

function BoxesLeft({ s }: { s: Row }) {
  const left = boxesLeft(s)
  if (!left) return null
  return <span className="whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">{left} of {s.pieces} boxes left to deliver</span>
}

function StatusCell({ s, can, onClick }: { s: Row; can: boolean; onClick: () => void }) {
  const g = statusGate(s)
  if (g.kind === 'bag') {
    return (
      <div title={g.reason} className="inline-flex flex-col items-start gap-1">
        <span className="inline-flex items-center gap-1"><ShipStatus s={s} /><Lock size={13} className="text-slate-400" /></span>
        <span className="text-[11px] text-slate-400">moves with bag</span>
        <BoxesLeft s={s} />
      </div>
    )
  }
  const sub = g.kind === 'prebag' && !CLOSED_STATUSES.includes(s.status) ? (s.is_third_party ? 'add tracking ID' : 'bag it to dispatch') : s.is_third_party && s.status === 'Booked with Carrier' ? 'carrier tracks it' : null
  if (!can) return <div className="inline-flex flex-col items-start gap-1"><ShipStatus s={s} />{sub && <span className="text-[11px] text-slate-400">{sub}</span>}<BoxesLeft s={s} /></div>
  return (
    <button onClick={onClick} title={g.kind === 'prebag' ? g.reason : 'Change status'} className="group inline-flex flex-col items-start gap-1">
      <span className="inline-flex items-center gap-1"><ShipStatus s={s} /><Pencil size={12} className="text-slate-300 group-hover:text-brand-600" /></span>
      {sub && <span className="text-[11px] text-slate-400">{sub}</span>}
      <BoxesLeft s={s} />
    </button>
  )
}

function PayCell({ s, can, canEdit, onPay, onWeigh, onPrefetch }: { s: Row; can: boolean; canEdit: boolean; onPay: () => void; onWeigh: () => void; onPrefetch: () => void }) {
  const p = payInfo(s)
  if (p.state === 'none') return <span className="text-xs text-slate-300">—</span>
  const amount = p.total > 0 ? `${p.estimate ? '~' : ''}${inr(p.total)}` : 'TBC'
  const body = (
    <>
      <div className="flex items-center gap-2">
        <span className={`font-semibold tabular-nums ${p.estimate ? 'text-slate-500' : ''}`}>{amount}</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${PAY_STYLE[p.state]}`}>{PAY_LABEL[p.state]}</span>
      </div>
      <div className="mt-0.5 text-[11px] text-slate-500">
        {s.payment_mode}{p.state === 'partly' && ` · ${inr(p.balance)} left`}
      </div>
    </>
  )
  return (
    <div>
      {can
        ? <button onClick={onPay} className="rounded-lg text-left hover:opacity-80" title="Payment details">{body}</button>
        : <div>{body}</div>}
      {p.estimate && canEdit && s.status !== 'Cancelled' && (
        <button onClick={onWeigh} onMouseEnter={onPrefetch} onTouchStart={onPrefetch} onFocus={onPrefetch}
          className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 hover:underline"><Scale size={12} /> Finalize invoice</button>
      )}
    </div>
  )
}

type Act = Record<'status' | 'pay' | 'bag' | 'weigh' | 'edit' | 'peek' | 'prefetch' | 'track' | 'viewBag' | 'copyLink', (s: Row) => void>
function Actions({ s, act, perms, compact = false }: { s: Row; act: Act; perms: { canEdit: boolean; canStatus: boolean; canBag: boolean; canPay: boolean }; compact?: boolean }) {
  const g = statusGate(s)
  const warm = { onMouseEnter: () => act.prefetch(s), onTouchStart: () => act.prefetch(s), onFocus: () => act.prefetch(s) }
  // "copy payment message" on every booking that still needs money (estimates: it asks to finalize first)
  const due = Number(s.total_amount) - Number(s.paid_amount ?? 0)
  const payable = perms.canPay && s.status !== 'Cancelled' && (!s.invoice_finalized || due > 0)
  return (
    <div className="flex items-center justify-end gap-0.5">
      {!compact && <button className={iconBtn} title="Quick view" onClick={() => act.peek(s)}><Eye size={18} /></button>}
      {perms.canEdit && (
        <button className={iconBtn} onClick={() => act.edit(s)}
          title={s.invoice_finalized ? 'Edit booking (invoice final: charges and chargeable weight are locked, actual weight can change)' : 'Edit booking: all details, boxes and weight'}>
          <Pencil size={18} />
        </button>
      )}
      {s.invoice_finalized
        ? <a className={iconBtn} title="Tax invoice (print or save as PDF)" href={`/shipments/${s.id}/invoice`} target="_blank" rel="noreferrer"><PdfIcon /></a>
        : <span className={`${iconBtn} cursor-not-allowed`} title="Tax invoice: finalize the invoice first (Weigh & finalize)"><PdfIcon muted /></span>}
      {payable && (
        <button onClick={() => act.copyLink(s)} {...(!s.invoice_finalized ? warm : {})}
          className={`${iconBtn} ${s.invoice_finalized ? 'text-indigo-600 hover:bg-indigo-50 hover:text-indigo-700' : 'text-slate-300 hover:bg-amber-50 hover:text-amber-600'}`}
          title={s.invoice_finalized ? 'Copy payment message (UPI QR, invoice PDF)' : 'Payment message: finalize the invoice first (opens Weigh & finalize)'}>
          <Link2 size={18} />
        </button>
      )}
      <a className={iconBtn} title="Print receipt" href={`/shipments/${s.id}/receipt`} target="_blank" rel="noreferrer"><Receipt size={18} /></a>
      <a className={iconBtn} title={`Print labels (${s.pieces} box${s.pieces > 1 ? 'es' : ''})`} href={`/shipments/${s.id}/label`} target="_blank" rel="noreferrer"><Tag size={18} /></a>
      <Pop width="w-56" button={() => <button className={iconBtn} title="More" {...warm}><MoreHorizontal size={18} /></button>}>
        {perms.canEdit && <button data-close className={mi} onClick={() => act.edit(s)}><Pencil size={15} /> Edit booking</button>}
        {perms.canEdit && <button data-close className={mi} onClick={() => act.weigh(s)}><Scale size={15} /> {s.invoice_finalized ? 'Final value' : 'Weigh & finalize'}</button>}
        {perms.canPay && <button data-close className={mi} onClick={() => act.pay(s)}><IndianRupee size={15} /> Payment</button>}
        {perms.canPay && s.invoice_finalized && s.status !== 'Cancelled' && Number(s.total_amount) - Number(s.paid_amount ?? 0) > 0 &&
          <button data-close className={mi} onClick={() => act.pay(s)}><Link2 size={15} /> Send payment link</button>}
        {payable && <button data-close className={mi} onClick={() => act.copyLink(s)}><Copy size={15} /> Copy payment message</button>}
        {perms.canStatus && g.kind !== 'bag' && <button data-close className={mi} onClick={() => act.status(s)}><FileText size={15} /> Change status</button>}
        {perms.canBag && !s.bag_id && !CLOSED_STATUSES.includes(s.status) && <button data-close className={mi} onClick={() => act.bag(s)}><Package size={15} /> Add to bag</button>}
        <div className="my-1 border-t border-slate-100" />
        <a data-close className={mi} href={`/shipments/${s.id}/receipt`} target="_blank" rel="noreferrer"><Receipt size={15} /> Receipt</a>
        {s.invoice_finalized
          ? <a data-close className={mi} href={`/shipments/${s.id}/invoice`} target="_blank" rel="noreferrer"><PdfIcon size={15} /> Tax invoice</a>
          : <span className={`${mi} cursor-not-allowed text-slate-300`} title="Finalize the invoice first"><PdfIcon size={15} muted /> Tax invoice</span>}
        <a data-close className={mi} href={`/shipments/${s.id}/label`} target="_blank" rel="noreferrer"><Tag size={15} /> Labels</a>
        <Link data-close className={mi} to={`/shipments/${s.id}`}><ExternalLink size={15} /> Open full page</Link>
        <button data-close className={mi} onClick={() => navigator.clipboard?.writeText(s.awb_number)}><Copy size={15} /> Copy AWB</button>
      </Pop>
    </div>
  )
}

/** The one thing to do next with a booking, shown as a button on phones. */
function nextStep(s: Row, act: Act, perms: { canEdit: boolean; canStatus: boolean; canBag: boolean; canPay: boolean }) {
  if (s.status === 'Cancelled') return null
  const p = payInfo(s)
  const g = statusGate(s)
  if (!s.invoice_finalized && perms.canEdit) return { label: 'Weigh & finalize', icon: Scale, run: () => act.weigh(s), warm: () => act.prefetch(s) }
  if (s.is_third_party && !s.third_party_awb && !CLOSED_STATUSES.includes(s.status) && perms.canEdit) return { label: 'Add tracking ID', icon: Navigation, run: () => act.track(s), warm: undefined }
  if (!s.bag_id && !CLOSED_STATUSES.includes(s.status) && perms.canBag) return { label: 'Add to bag', icon: Package, run: () => act.bag(s), warm: undefined }
  if (g.kind === 'free' && !CLOSED_STATUSES.includes(s.status) && !(s.is_third_party && s.status === 'Booked with Carrier') && perms.canStatus) return { label: s.status === 'Out for Delivery' ? 'Mark delivered' : 'Update status', icon: FileText, run: () => act.status(s), warm: undefined }
  if (p.balance > 0 && perms.canPay && (s.status === 'Delivered' || g.kind === 'free')) return { label: `Collect ${inr(p.balance)}`, icon: IndianRupee, run: () => act.pay(s), warm: undefined }
  return null
}

function MobileCard({ s, cust = null, split, onOpenBag, selected, selecting, onToggle, onOpen, act, perms, flash = false, onTouch }: {
  s: Row; cust?: CustLite | null; split?: BagContent[]; onOpenBag?: (bagId: string) => void; selected: boolean; selecting: boolean; onToggle: () => void; onOpen: (e: React.MouseEvent) => void; act: Act
  flash?: boolean; onTouch?: () => void
  perms: { canEdit: boolean; canStatus: boolean; canBag: boolean; canPay: boolean }
}) {
  const g = statusGate(s)
  const p = payInfo(s)
  const next = selecting ? null : nextStep(s, act, perms)
  return (
    <li data-row={s.id} onClickCapture={onTouch} onClick={onOpen} className={`px-4 py-4 transition active:bg-slate-50 ${selected ? 'bg-brand-50/70' : ''} ${flash ? 'bg-amber-50 ring-2 ring-inset ring-amber-300' : ''}`}>
      <div className="flex gap-3">
        {selecting && <input type="checkbox" checked={selected} onChange={onToggle} onClick={(e) => e.stopPropagation()} className="mt-1 h-5 w-5 shrink-0" />}
        <div className="min-w-0 flex-1">
          {/* AWB + status */}
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[15px] font-semibold">{s.awb_number}</span>
            <span className="inline-flex shrink-0 items-center gap-1"><ShipStatus s={s} />{g.kind === 'bag' && <Lock size={12} className="text-slate-400" />}</span>
          </div>
          {/* receiver first, then route */}
          <div className="mt-2 flex items-center gap-2 text-[15px] font-bold leading-snug text-ink">
            <span className="truncate">{s.receiver_name}</span>
            <a href={`tel:${s.receiver_phone}`} onClick={(e) => e.stopPropagation()} className="inline-flex shrink-0 items-center gap-1 text-brand-700"><Phone size={13} />{s.receiver_phone}</a>
          </div>
          <div className="mt-0.5 flex items-baseline gap-1.5 text-sm text-slate-500">
            <span className="truncate">{s.sender_city || '—'}</span><span className="shrink-0 text-slate-300">→</span><span className="truncate">{s.receiver_city}</span>
            <span className="shrink-0 text-slate-400">{s.receiver_pincode}</span>
          </div>
          {/* sender */}
          <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-slate-500">
            <span className="shrink-0 text-slate-400">From</span>
            <span className="truncate font-medium text-slate-700">{s.sender_company || s.sender_name}</span>
            {s.sender_phone && <span className="shrink-0">· {s.sender_phone}</span>}
            {cust && <CustChip c={cust} small />}
          </div>
          {/* facts */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-slate-400">{fmtDate(s.booking_date)} · {s.pieces} box{s.pieces > 1 ? 'es' : ''} · {s.invoice_finalized ? s.chargeable_weight : s.actual_weight} kg</span>
            {isSplit(split, s.pieces) ? <>
              {split!.map((c) => (
                <button key={c.bag_id} type="button" onClick={(e) => { e.stopPropagation(); onOpenBag?.(c.bag_id) }} title={`${c.bag_code} (${allDelivered(c) ? 'delivered' : c.bag_status}): ${boxesText(c)}`}
                  className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${allDelivered(c) ? 'bg-slate-100 text-slate-400 line-through' : BAG_RELEASED.includes(c.bag_status) ? 'bg-emerald-50 text-emerald-700' : 'bg-violet-50 text-violet-700'}`}>{c.bag_code.slice(-6)} <span className="font-sans font-normal">· {c.piece_nos ? `#${c.piece_nos.join(',')}` : 'all'}</span></button>
              ))}
              {perms.canBag && (!CLOSED_STATUSES.includes(s.status) || (s.status === 'Delivered' && split!.reduce((a, c) => a + c.boxes, 0) < s.pieces)) && <button onClick={(e) => { e.stopPropagation(); act.bag(s) }} className="inline-flex items-center gap-0.5 rounded border border-dashed border-violet-300 px-1.5 py-0.5 text-[11px] text-violet-700"><Pencil size={10} /> Boxes</button>}
            </> : s.bags && s.status === 'Delivered' && boxesLeft(s) === 0
              ? <button type="button" onClick={(e) => { e.stopPropagation(); act.viewBag(s) }} title="Delivered" className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-400 line-through">{s.bags.bag_code.slice(-6)}</button>
              : s.bags && (perms.canBag && s.bags.status === 'Open'
              ? <button onClick={(e) => { e.stopPropagation(); act.bag(s) }} title="Change bag" className="inline-flex items-center gap-1 rounded bg-violet-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-violet-700">{s.bags.bag_code.slice(-6)} <Pencil size={10} /></button>
              : <button type="button" onClick={(e) => { e.stopPropagation(); act.viewBag(s) }} className="rounded bg-violet-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-violet-700">{s.bags.bag_code.slice(-6)}</button>)}
            <BoxesLeft s={s} />
            {s.is_third_party && (s.third_party_awb
              ? <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-700">{s.third_party_carrier} · <span className="font-mono">{s.third_party_awb}</span></span>
              : <Tagx tone="bg-indigo-50 text-indigo-700">{s.third_party_carrier || 'Carrier'}: no tracking ID</Tagx>)}
            {s.booked_via === 'web' && <Tagx tone="bg-sky-100 text-sky-800"><Globe size={11} className="-mt-0.5 mr-0.5 inline" />Online</Tagx>}
            {s.needs_review && <Tagx tone="bg-amber-100 text-amber-800">Needs details</Tagx>}
            {s.pickup_required && <Tagx tone="bg-sky-50 text-sky-700">Pickup</Tagx>}
            {s.payment_mode === 'COD' && <Tagx tone="bg-violet-50 text-violet-700">COD {inr(s.cod_amount)}</Tagx>}
          </div>
          {/* money + actions */}
          <div className="mt-3 flex items-center gap-2">
            {p.state !== 'none' && (
              <button onClick={(e) => { e.stopPropagation(); if (perms.canPay) act.pay(s) }} className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap">
                <span className={`text-sm font-semibold tabular-nums ${p.estimate ? 'text-slate-500' : ''}`}>{p.total > 0 ? `${p.estimate ? '~' : ''}${inr(p.total)}` : 'TBC'}</span>
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${PAY_STYLE[p.state]}`}>{PAY_LABEL[p.state]}</span>
                <span className="text-[11px] text-slate-400">{s.payment_mode}</span>
              </button>
            )}
            {!selecting && <div onClick={(e) => e.stopPropagation()} className="-mr-2 ml-auto shrink-0"><Actions s={s} act={act} perms={perms} compact /></div>}
          </div>
          {/* the next thing to do */}
          {next && (
            <button onClick={(e) => { e.stopPropagation(); next.run() }} onTouchStart={next.warm}
              className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-brand-50 text-sm font-semibold text-brand-700 ring-1 ring-brand-100 active:bg-brand-100">
              <next.icon size={16} /> {next.label}
            </button>
          )}
        </div>
      </div>
    </li>
  )
}

function Chip({ children, onClear }: { children: React.ReactNode; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-1 pl-2.5 pr-1 text-xs font-medium text-brand-700 ring-1 ring-brand-100">
      {children}<button onClick={onClear} className="rounded-full p-0.5 hover:bg-brand-100" title="Remove"><X size={12} /></button>
    </span>
  )
}

function Sel({ label, value, onChange, options, names = {} }: {
  label: string; value: string; onChange: (v: string) => void; options: readonly string[]; names?: Record<string, string>
}) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Any</option>
        {options.map((o) => <option key={o} value={o}>{names[o] ?? o}</option>)}
      </select>
    </label>
  )
}

// ───────── add to bag ─────────

type OpenBag = { id: string; bag_code: string; destination: string | null; notes: string | null; bookings: number; pieces: number; contents_weight: number; created_at: string }
type InBag = { bag_id: string; receiver_name: string; receiver_phone: string; receiver_city: string; receiver_pincode: string }

/** Pick an open bag (shown as a grid of cards: who's inside first) and add / move the booking(s) into it. */
function BulkBagModal({ ids, rows, onClose, onDone }: { ids: string[]; rows: Row[]; onClose: () => void; onDone: () => void }) {
  const one = ids.length === 1 ? rows.find((r) => r.id === ids[0]) : null
  const current = one?.bag_id ?? null
  const [bags, setBags] = useState<OpenBag[] | null>(null)
  const [inside, setInside] = useState<Record<string, InBag[]>>({})
  const [bag, setBag] = useState('')
  const [q, setQ] = useState('')
  const [newDest, setNewDest] = useState(one?.receiver_pincode ?? '')
  const [move, setMove] = useState(!!current)
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState<string[]>([])
  // Bookings with more than one box: all boxes together (null) or chosen boxes ([1, 3]).
  const multi = useMemo(() => rows.filter((r) => ids.includes(r.id) && r.pieces > 1), [rows, ids])
  const [spots, setSpots] = useState<Record<string, BoxSpot[]>>({})
  const [choice, setChoice] = useState<Record<string, number[] | null>>({})
  // Pop-up asking about boxes opens first; "Choose boxes" is picked by default (the boxes not in a bag yet).
  const [askBoxes, setAskBoxes] = useState(multi.length > 0)
  useEffect(() => {
    loadBoxSpots(multi).then((m) => {
      setSpots(m)
      setChoice((c) => {
        const out = { ...c }
        for (const r of multi) if (!(r.id in out)) out[r.id] = (m[r.id] ?? []).filter((b) => !b.bag_id).map((b) => b.piece_no)
        return out
      })
    })
  }, [multi])
  const choiceText = (r: Row) => { const v = choice[r.id]; return v == null ? `all ${r.pieces} boxes` : v.length ? `box ${v.join(', ')} of ${r.pieces}` : 'no box picked' }
  const oneSpots = one ? spots[one.id] : undefined
  const oneSplit = !!oneSpots && new Set(oneSpots.map((b) => b.bag_id)).size > 1

  useEffect(() => {
    supabase.from('bag_summary').select('id, bag_code, destination, notes, bookings, pieces, contents_weight, created_at').eq('status', 'Open').order('bag_code')
      .then(async ({ data }) => {
        const list = (data as OpenBag[]) ?? []
        setBags(list)
        if (!list.length) return
        const s = await loadBagItems<InBag & { id: string; actual_weight: number; pieces: number }>(list.map((b) => b.id), 'id, receiver_name, receiver_phone, receiver_city, receiver_pincode, actual_weight, pieces')
        const m: Record<string, InBag[]> = {}
        for (const x of s) (m[x.bag_id] ??= []).push(x)
        setInside(m)
      })
  }, [])

  const pin = one?.receiver_pincode
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    const list = (bags ?? []).filter((b) => b.id !== current || (one?.pieces ?? 1) > 1).filter((b) => !t || [b.bag_code, b.destination, b.notes,
      ...(inside[b.id] ?? []).flatMap((x) => [x.receiver_name, x.receiver_phone, x.receiver_city, x.receiver_pincode])].join(' ').toLowerCase().includes(t))
    // Empty bags first, then bags going to the same PIN as this booking.
    const empty = (b: OpenBag) => Number(!Number(b.bookings) && !(inside[b.id] ?? []).length)
    const same = (b: OpenBag) => Number(!!pin && (!!b.destination?.includes(pin) || (inside[b.id] ?? []).some((x) => x.receiver_pincode === pin)))
    return [...list].sort((a, b) => empty(b) - empty(a) || same(b) - same(a))
  }, [bags, inside, q, current, pin])

  async function run() {
    setBusy(true); setLog([])
    let target = bag
    if (target === 'new') {
      const { data, error } = await supabase.from('bags').insert({ destination: newDest || null }).select('id, bag_code').single()
      if (error) { setLog([error.message]); setBusy(false); return }
      target = data.id as string
    }
    const out: string[] = []
    for (const id of ids) {
      const awb = rows.find((r) => r.id === id)?.awb_number
      if (!awb) continue
      const pick = choice[id] ?? null
      if (pick && !pick.length) { out.push(`${awb}: pick at least one box`); continue }
      // Chosen boxes always move here; "all boxes" moves boxes from other open bags only if "move" is ticked.
      const { data, error } = await supabase.rpc('add_boxes_to_bag', { p_bag: target, p_shipment: id, p_pieces: pick, p_move: pick ? true : move })
      const r = data as { pieces: number; total_pieces: number; boxes: number[] | null } | null
      out.push(error ? `${awb}: ${error.message}`
        : `✓ ${awb}${r && r.total_pieces > 1 ? ` · ${r.boxes && r.boxes.length < r.total_pieces ? `box ${r.boxes.join(', ')} of ${r.total_pieces}` : `all ${r.total_pieces} boxes`}` : ''}`)
    }
    setLog(out); setBusy(false)
    if (out.every((l) => l.startsWith('✓'))) onDone()
  }

  const card = 'relative flex flex-col rounded-xl border p-3 text-left text-sm transition'
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" onClick={onClose}>
      <div className="flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-2xl sm:max-w-4xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="space-y-3 border-b border-slate-100 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-lg font-semibold">{current ? 'Change bag' : 'Add to bag'}</h3>
              <p className="truncate text-sm text-slate-500">
                {one ? <><b className="text-ink">{one.receiver_name}</b> · {one.receiver_phone} · <span className="font-mono">{one.awb_number}</span> · {one.receiver_city} {one.receiver_pincode}
                  {current && one.bags && !oneSplit && <> · now in <span className="font-mono text-violet-700">{one.bags.bag_code}</span></>}</> : `${ids.length} bookings`}
              </p>
              {oneSpots && oneSplit && (
                <p className="mt-1 flex flex-wrap gap-1 text-xs text-slate-500">Boxes now:
                  {oneSpots.map((b) => <span key={b.piece_no} className="rounded bg-slate-100 px-1.5 font-mono">{b.piece_no} → {b.bag_code ?? 'no bag'}</span>)}
                </p>
              )}
            </div>
            <button className="rounded-lg p-1 text-slate-400 hover:bg-slate-100" onClick={onClose}><X size={18} /></button>
          </div>
          {multi.length > 0 && (
            <button type="button" onClick={() => setAskBoxes(true)} className="flex w-full flex-wrap items-center gap-2 rounded-xl border border-violet-200 bg-violet-50/60 px-3 py-2 text-left text-sm hover:bg-violet-50">
              <Package size={15} className="text-violet-700" />
              {multi.map((r) => <span key={r.id}><span className="font-mono">{r.awb_number}</span>: <b>{choiceText(r)}</b></span>)}
              <span className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-violet-700"><Pencil size={12} /> Change boxes</span>
            </button>
          )}
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" autoFocus placeholder={`Search ${bags?.length ?? ''} open bags: name, phone, bag no., PIN…`} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {!bags ? <Spinner /> : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <button onClick={() => setBag('new')} className={`${card} items-center justify-center border-dashed ${bag === 'new' ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-600' : 'border-slate-300 text-slate-500 hover:border-brand-500 hover:text-brand-700'}`}>
                <Plus size={20} /><span className="mt-1 font-semibold">New bag</span>
                {bag === 'new' && <input className="input mt-2 text-center" placeholder="Destination / PIN" value={newDest} onClick={(e) => e.stopPropagation()} onChange={(e) => setNewDest(e.target.value)} />}
              </button>
              {shown.map((b) => {
                const who = inside[b.id] ?? []
                const sel = bag === b.id
                const samePin = !!pin && who.some((x) => x.receiver_pincode === pin)
                return (
                  <button key={b.id} onClick={() => setBag(b.id)} className={`${card} ${sel ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-600' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}>
                    {who.length ? (
                      <>
                        <div className="truncate pr-6 text-[15px] font-bold text-ink">{who[0].receiver_name}</div>
                        <div className="text-sm font-semibold text-slate-700">{who[0].receiver_phone}</div>
                        {who.length > 1 && <div className="text-xs text-slate-500">+ {who.length - 1} more: {who.slice(1, 3).map((x) => x.receiver_name).join(', ')}{who.length > 3 ? '…' : ''}</div>}
                      </>
                    ) : <div className="pr-6 text-[15px] font-bold text-slate-400">Empty bag</div>}
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-violet-700">{b.bag_code}</span>
                      {b.destination && <span>→ {b.destination}</span>}
                      {samePin && <span className="rounded bg-emerald-50 px-1.5 font-medium text-emerald-700">same PIN</span>}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">{Number(b.bookings) ? `${b.bookings} item${Number(b.bookings) === 1 ? '' : 's'} · ${b.pieces} box${Number(b.pieces) === 1 ? '' : 'es'} · ${Number(b.contents_weight)} kg` : 'Nothing in it yet'}</div>
                    {b.notes && <div className="mt-1.5 truncate rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-900">{b.notes}</div>}
                    {sel && <span className="absolute right-2.5 top-2.5 grid h-5 w-5 place-items-center rounded-full bg-brand-600 text-[11px] text-white">✓</span>}
                  </button>
                )
              })}
            </div>
          )}
          {bags && !shown.length && q && <p className="mt-4 text-center text-sm text-slate-400">No open bag matches “{q}”.</p>}
        </div>

        <div className="space-y-2 border-t border-slate-100 p-4">
          {log.length > 0 && <div className="max-h-28 overflow-auto rounded-lg bg-slate-50 p-2 font-mono text-xs">{log.map((l, i) => <div key={i} className={l.startsWith('✓') ? 'text-emerald-700' : 'text-red-600'}>{l}</div>)}</div>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <label className="mr-auto flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={move} onChange={(e) => setMove(e.target.checked)} /> Move it if it's already in another open bag</label>
            <button className="btn-ghost" onClick={log.length ? onDone : onClose}>{log.length ? 'Done' : 'Cancel'}</button>
            <button className="btn-primary" disabled={!bag || busy || Object.values(choice).some((v) => v !== null && !v.length)} onClick={run}>
              {busy ? 'Saving…' : one && choice[one.id] ? `Add ${choice[one.id]!.length} box${choice[one.id]!.length === 1 ? '' : 'es'} to bag` : current && !(one && one.pieces > 1) ? 'Move to this bag' : 'Add to bag'}
            </button>
          </div>
        </div>
      </div>

      {/* Boxes pop-up: shown first for bookings with more than one box */}
      {askBoxes && multi.length > 0 && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4" onClick={(e) => e.stopPropagation()}>
          <div className="flex max-h-[85vh] w-full max-w-xl flex-col rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-5">
              <div>
                <h3 className="text-lg font-semibold">Which boxes go in the bag?</h3>
                <p className="text-sm text-slate-500">{multi.length > 1 ? `${multi.length} bookings have more than one box.` : 'This booking has more than one box.'} Put them together, or pick boxes to bag separately.</p>
              </div>
              <button className="rounded-lg p-1 text-slate-400 hover:bg-slate-100" onClick={onClose}><X size={18} /></button>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
              {multi.map((r) => (
                <BoxPicker key={r.id} awb={r.awb_number} spots={spots[r.id] ?? Array.from({ length: r.pieces }, (_, i) => ({ piece_no: i + 1, bag_id: null, bag_code: null, bag_status: null }))}
                  target={bag === 'new' ? '' : bag} targetCode={bag === 'new' ? 'the new bag' : bags?.find((b) => b.id === bag)?.bag_code}
                  value={choice[r.id] ?? null} onChange={(v) => setChoice((c) => ({ ...c, [r.id]: v }))} />
              ))}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 p-4">
              <button className="btn-ghost" onClick={onClose}>Cancel</button>
              <button className="btn-primary" disabled={Object.values(choice).some((v) => v !== null && !v.length)} onClick={() => setAskBoxes(false)}>Next: pick a bag</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}