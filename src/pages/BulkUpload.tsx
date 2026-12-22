// /home/claude/cargoflow/src/pages/BulkUpload.tsx
// Bulk upload: many bookings at once from an Excel (.xlsx) or CSV file.
// Optional vendor code (customers.customer_code): typed once for the whole file, or per row in the "Vendor code"
// column. Rows with a code are booked under that customer: sent from them and billed to their account.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle, Building2, CheckCircle2, ChevronLeft, ChevronRight, Download, FileSpreadsheet, Loader2, Pencil, RotateCcw, Tag, Trash2, Upload, X, XCircle,
} from 'lucide-react'
import readXlsxFile from 'read-excel-file/browser'
import writeXlsxFile from 'write-excel-file/browser'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { CARRIER_LIST, carrierTrackUrl, useNetwork } from '../lib/network'
import { chargeableWeight, computeCharges, inr } from '../lib/charges'
import { quote, useRates, type RateData } from '../lib/rates'
import { isPin, lookupPincode } from '../lib/pincode'
import { cleanPhone } from '../lib/phone'
import { splitDetails } from '../lib/splitDetails'
import { normalizeCode, resolveCodes, type CodeCustomer } from '../lib/customerCode'
import {
  CHARGE_KEYS, MODES, PAYMENT_METHODS, PAYMENT_MODES, PRODUCT_TYPES, SERVICES, type ChargeFields, type CompanySettings, type Location,
} from '../lib/types'

// ───────── template columns ─────────
type Col = { key: string; label: string; req?: boolean; example: string; help: string; width?: number }
const COLS: Col[] = [
  { key: 'vendor_code', label: 'Vendor code', example: '', help: 'Optional: the customer code. The booking goes under that customer (sent from them, billed to their account). Blank = the code typed on the upload page, or none', width: 12 },
  { key: 'receiver_name', label: 'Receiver name', req: true, example: 'Ningthou Traders', help: 'Person or shop receiving the parcel', width: 22 },
  { key: 'receiver_phone', label: 'Receiver phone', req: true, example: '9876543210', help: '10 digits', width: 14 },
  { key: 'receiver_address', label: 'Receiver address', req: true, example: 'Thangal Bazar', help: 'House, street, area', width: 28 },
  { key: 'receiver_pincode', label: 'Receiver PIN', req: true, example: '795001', help: '6 digits. City and state fill in from it', width: 12 },
  { key: 'receiver_city', label: 'Receiver city', example: '', help: 'Optional: filled from the PIN', width: 14 },
  { key: 'receiver_state', label: 'Receiver state', example: '', help: 'Optional: filled from the PIN', width: 14 },
  { key: 'receiver_company', label: 'Receiver company', example: '', help: 'Optional', width: 16 },
  { key: 'receiver_gstin', label: 'Receiver GSTIN', example: '', help: 'Optional', width: 16 },
  { key: 'boxes', label: 'Boxes', req: true, example: '2', help: 'Number of boxes (1 if blank)', width: 8 },
  { key: 'weight_kg', label: 'Weight kg', req: true, example: '12.5', help: 'Total weight of all boxes', width: 10 },
  { key: 'product', label: 'Product', example: 'Parcel / Box', help: PRODUCT_TYPES.join(', '), width: 14 },
  { key: 'transport', label: 'Transport', example: 'Air', help: `${MODES.join(', ')} (Air if blank)`, width: 10 },
  { key: 'service', label: 'Service', example: 'Express', help: `${SERVICES.join(', ')} (Express if blank)`, width: 10 },
  { key: 'payment', label: 'Payment', example: 'To Pay', help: `${PAYMENT_MODES.join(', ')} (To Pay if blank)`, width: 10 },
  { key: 'cod_amount', label: 'COD amount', example: '', help: 'Only for COD: goods value to collect', width: 11 },
  { key: 'pickup', label: 'Pickup', example: 'no', help: 'yes / no', width: 8 },
  { key: 'delivery', label: 'Door delivery', example: 'no', help: 'yes / no', width: 10 },
  { key: 'sender_name', label: 'Sender name', example: '', help: 'Leave all sender columns blank to send from your branch', width: 18 },
  { key: 'sender_phone', label: 'Sender phone', example: '', help: '10 digits', width: 14 },
  { key: 'sender_address', label: 'Sender address', example: '', help: '', width: 24 },
  { key: 'sender_pincode', label: 'Sender PIN', example: '', help: '6 digits', width: 11 },
  { key: 'sender_city', label: 'Sender city', example: '', help: 'Optional: filled from the PIN', width: 14 },
  { key: 'sender_state', label: 'Sender state', example: '', help: 'Optional: filled from the PIN', width: 14 },
  { key: 'sender_company', label: 'Sender company', example: '', help: 'Optional', width: 16 },
  { key: 'sender_gstin', label: 'Sender GSTIN', example: '', help: 'Optional', width: 16 },
  { key: 'rate_per_kg', label: 'Rate per kg', example: '', help: 'Leave blank to use the rate card', width: 11 },
  { key: 'docket_charge', label: 'Docket charge', example: '', help: 'Optional ₹. Blank = no docket charge', width: 12 },
  { key: 'fuel_surcharge_pct', label: 'Fuel surcharge %', example: '', help: 'Optional % of freight. Blank = none', width: 12 },
  { key: 'pickup_charge', label: 'Pickup charge', example: '', help: 'Optional ₹. Blank = none', width: 12 },
  { key: 'packaging_charge', label: 'Packaging charge', example: '', help: 'Optional ₹. Blank = none', width: 12 },
  { key: 'handling_charge', label: 'Handling charge', example: '', help: 'Optional ₹. Blank = none', width: 12 },
  { key: 'cod_charge', label: 'COD charge', example: '', help: 'Optional ₹. Blank = none', width: 11 },
  { key: 'extra_mile_charge', label: 'Extra-mile charge', example: '', help: 'Optional ₹. Blank = none', width: 12 },
  { key: 'insurance_charge', label: 'Insurance charge', example: '', help: 'Optional ₹. Blank = none', width: 12 },
  { key: 'other_charges', label: 'Other charges', example: '', help: 'Optional ₹. Blank = none', width: 12 },
  { key: 'gst_pct', label: 'GST %', example: '', help: 'Optional, e.g. 18. Blank = no GST', width: 8 },
  { key: 'discount', label: 'Discount', example: '', help: 'Optional ₹', width: 10 },
  { key: 'finalize', label: 'Finalize invoice', example: 'no', help: 'yes = weights are final, invoice can be printed', width: 12 },
  { key: 'amount_received', label: 'Amount received', example: '', help: 'Paid now. Prepaid = full amount if blank', width: 13 },
  { key: 'received_via', label: 'Received via', example: '', help: `${PAYMENT_METHODS.join(', ')} (Cash if blank)`, width: 12 },
  { key: 'carrier', label: 'Carrier', example: '', help: 'Third-party mode only: India Post, DTDC… (blank = your default carrier)', width: 14 },
  { key: 'carrier_tracking_id', label: 'Carrier tracking ID', example: '', help: 'Third-party mode only: the carrier\'s tracking / consignment no.', width: 18 },
  { key: 'carrier_cost', label: 'Carrier cost', example: '', help: 'Third-party mode only: carrier charge (₹), added to the invoice', width: 11 },
  { key: 'customer_invoice_no', label: 'Customer invoice no', example: '', help: 'Optional: their invoice / reference', width: 16 },
  { key: 'notes', label: 'Notes', example: '', help: 'Optional', width: 20 },
  { key: 'receiver_details', label: 'Receiver details', example: '', help: 'Optional shortcut: name, phone, address, PIN in ONE cell separated by commas. Split into the receiver columns automatically', width: 40 },
  { key: 'sender_details', label: 'Sender details', example: '', help: 'Optional shortcut: name, phone, address, PIN in one cell separated by commas', width: 36 },
]
const MAX_ROWS = 500

/**
 * Sample bookings put in both templates. They are real, valid rows, so the template uploads as-is.
 * Replace them with your own bookings (or delete them) before uploading for real.
 * Row 3 shows the "Receiver details" shortcut: everything in one cell, separated by commas.
 */
const SAMPLE_ROWS: Raw[] = [
  { receiver_name: 'Ningthou Traders', receiver_phone: '9876543210', receiver_address: 'Shop 12, Thangal Bazar', receiver_pincode: '795001',
    boxes: '2', weight_kg: '12.5', product: 'Parcel / Box', transport: 'Air', service: 'Express', payment: 'To Pay', pickup: 'no', delivery: 'no',
    finalize: 'no', notes: 'Sample: To Pay, shows as due' },
  { receiver_name: 'Sana Medicals', receiver_phone: '9612345678', receiver_address: 'Keishampat Leirak', receiver_pincode: '795001',
    boxes: '1', weight_kg: '3', product: 'Medicines', transport: 'Air', service: 'Express', payment: 'Prepaid', pickup: 'no', delivery: 'yes',
    packaging_charge: '30', gst_pct: '18', finalize: 'yes', received_via: 'UPI', customer_invoice_no: 'SM-1042', notes: 'Sample: Prepaid, paid by UPI, invoice final' },
  { receiver_details: 'Bijoy Kumar, 9862012345, Lamka Bazar, Churachandpur, Manipur 795128',
    boxes: '3', weight_kg: '20', product: 'Garments', transport: 'Surface', service: 'Standard', payment: 'COD', cod_amount: '4500', pickup: 'no', delivery: 'yes',
    finalize: 'no', notes: 'Sample: details in one cell, COD' },
]
const norm = (h: unknown) => String(h ?? '').toLowerCase().replace(/[*()]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
const HEADER_MAP: Record<string, string> = Object.fromEntries(COLS.flatMap((c) => [[norm(c.key), c.key], [norm(c.label), c.key]]))
Object.assign(HEADER_MAP, {
  phone: 'receiver_phone', mobile: 'receiver_phone', pincode: 'receiver_pincode', pin: 'receiver_pincode', weight: 'weight_kg', pieces: 'boxes',
  mode: 'transport', payment_mode: 'payment', name: 'receiver_name', address: 'receiver_address',
  receiver: 'receiver_details', consignee: 'receiver_details', consignee_details: 'receiver_details', receiver_info: 'receiver_details',
  delivery_details: 'receiver_details', to: 'receiver_details', sender: 'sender_details', consignor: 'sender_details', from: 'sender_details',
  vendor: 'vendor_code', vendor_id: 'vendor_code', customer_code: 'vendor_code', client_code: 'vendor_code', party_code: 'vendor_code',
})

/** Fill receiver_* / sender_* columns from a combined "details" cell (or a comma-joined name cell). */
function expandDetails(raw: Raw): Raw {
  const out = { ...raw }
  for (const who of ['receiver', 'sender'] as const) {
    let src = out[`${who}_details`] ?? ''
    // the whole thing typed into the name column
    if (!src && (out[`${who}_name`] ?? '').includes(',') && !out[`${who}_phone`] && !out[`${who}_address`]) { src = out[`${who}_name`]; out[`${who}_name`] = '' }
    if (src) {
      const d = splitDetails(src)
      if (!out[`${who}_name`]) out[`${who}_name`] = d.name
      if (!out[`${who}_phone`]) out[`${who}_phone`] = d.phone
      if (!out[`${who}_address`]) out[`${who}_address`] = d.address
      if (!out[`${who}_pincode`]) out[`${who}_pincode`] = d.pincode
      out[`_${who}_split`] = '1'
    }
    // PIN written at the end of the address
    if (!out[`${who}_pincode`] && out[`${who}_address`]) {
      const m = out[`${who}_address`].match(/(?:^|\D)(\d{6})\s*\.?$/)
      if (m) { out[`${who}_pincode`] = m[1]; out[`${who}_address`] = out[`${who}_address`].replace(/(\d{6})\s*\.?$/, '').replace(/[,\s-]+$/, '').trim() }
    }
  }
  return out
}

type Raw = Record<string, string>
interface Party { name: string; company: string; phone: string; address: string; city: string; state: string; pincode: string; gstin: string }
interface Checked {
  n: number                    // row number in the file (header = 1)
  raw: Raw
  errors: string[]
  warnings: string[]
  row?: Record<string, unknown> // ready to insert
  boxes: number; weight: number; total: number; received: number; method: string
  receiver: Party; sender: Party | null
  vendor: CodeCustomer | null   // customer the row is booked under (from the vendor code)
}
interface Result { n: number; ok: boolean; awb?: string; id?: string; error?: string }

// ───────── small helpers ─────────
const yes = (v: string) => /^(y|yes|true|1)$/i.test(v.trim())
const num = (v: string) => { const x = Number(String(v).replace(/[₹,\s]/g, '')); return Number.isFinite(x) ? x : NaN }
const pick = <T extends readonly string[]>(list: T, v: string, dflt: T[number]): T[number] | null => {
  if (!v.trim()) return dflt
  const flat = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '') // "Parcel / Box" = "parcel box" = "parcelbox"
  const k = flat(v)
  return list.find((x) => flat(x) === k) ?? list.find((x) => flat(x).startsWith(k)) ?? null
}
function parseCsv(input: string): string[][] {
  let text = input.replace(/^/, '')
  // Excel's "sep=;" first line, else guess from the header: comma, semicolon or tab
  let sep = ','
  const sepLine = text.match(/^sep=(.)\r?\n/i)
  if (sepLine) { sep = sepLine[1]; text = text.slice(sepLine[0].length) }
  else {
    const first = text.split(/\r?\n/, 1)[0]
    const count = (c: string) => first.split(c).length - 1
    sep = [',', ';', '\t'].reduce((a, c) => (count(c) > count(a) ? c : a), ',')
  }
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') q = false; else cell += ch
    } else if (ch === '"') q = true
    else if (ch === sep) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows
}
async function pool<T>(items: T[], size: number, fn: (x: T, i: number) => Promise<void>) {
  let next = 0
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (next < items.length) { const i = next++; await fn(items[i], i) } }))
}

export default function BulkUpload() {
  const { profile, currentLocation } = useAuth()
  const { tp } = useNetwork()
  const rates = useRates()
  const [settings, setSettings] = useState<CompanySettings | null>(null)
  const [fileName, setFileName] = useState('')
  const [rows, setRows] = useState<Checked[] | null>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const [onlyProblems, setOnlyProblems] = useState(false)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState(0)
  const [results, setResults] = useState<Result[] | null>(null)
  const [drag, setDrag] = useState(false)
  const [editN, setEditN] = useState<number | null>(null) // row being edited
  // vendor code for the whole file (a row's own "Vendor code" column wins)
  const [vendorCode, setVendorCode] = useState('')
  const [vendorHit, setVendorHit] = useState<CodeCustomer | null | 'looking'>(null)
  const [codeDraft, setCodeDraft] = useState('') // step 2: change the file's code
  const input = useRef<HTMLInputElement>(null)

  // show which customer the typed code belongs to
  useEffect(() => {
    if (!vendorCode) { setVendorHit(null); return }
    setVendorHit('looking')
    const t = setTimeout(async () => { const m = await resolveCodes([vendorCode]); setVendorHit(m.get(vendorCode) ?? null) }, 300)
    return () => clearTimeout(t)
  }, [vendorCode])

  useEffect(() => { supabase.from('company_settings').select('*').eq('id', 1).single().then(({ data }) => setSettings(data as CompanySettings)) }, [])

  // ───────── template ─────────
  async function downloadXlsx() {
    const head = COLS.map((c) => ({ value: c.label + (c.req ? ' *' : ''), fontWeight: 'bold' as const, backgroundColor: c.req ? '#D9EFD2' : '#F1F5F9' }))
    const ex = SAMPLE_ROWS.map((r) => COLS.map((c) => ({ value: r[c.key] ?? '' })))
    const help = [[{ value: 'Column', fontWeight: 'bold' as const }, { value: 'Required', fontWeight: 'bold' as const }, { value: 'What to enter', fontWeight: 'bold' as const }],
      ...COLS.map((c) => [{ value: c.label }, { value: c.req ? 'Yes' : '' }, { value: c.help }])]
    await writeXlsxFile([
      { sheet: 'Bookings', data: [head, ...ex], columns: COLS.map((c) => ({ width: c.width ?? 14 })), stickyRowsCount: 1 },
      { sheet: 'How to fill', data: help, columns: [{ width: 22 }, { width: 10 }, { width: 70 }], stickyRowsCount: 1 },
    ]).toFile('mateng-bulk-bookings-template.xlsx')
  }
  function downloadCsv() {
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
    const csv = [COLS.map((c) => esc(c.label + (c.req ? ' *' : ''))).join(','), ...SAMPLE_ROWS.map((r) => COLS.map((c) => esc(r[c.key] ?? '')).join(','))].join('\n')
    const a = document.createElement('a')
    // "sep=," makes Excel open it in columns even where the computer's list separator is ";"
    a.href = URL.createObjectURL(new Blob(['sep=,\n' + csv], { type: 'text/csv' }))
    a.download = 'mateng-bulk-bookings-template.csv'; a.click()
  }

  // ───────── read the file ─────────
  async function readFile(f: File) {
    setError(''); setResults(null); setRows(null); setFileName(f.name)
    try {
      let grid: string[][]
      if (/\.csv$/i.test(f.name) || f.type === 'text/csv') grid = parseCsv(await f.text())
      else if (/\.xlsx$/i.test(f.name)) grid = (await readXlsxFile(f))[0].data.map((r) => r.map((c) => (c == null ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c))))
      else return setError('Use the .xlsx or .csv template. Old .xls files: open in Excel and “Save as” .xlsx first.')
      const hi = grid.findIndex((r) => r.some((c) => ['receiver_name', 'receiver_details'].includes(HEADER_MAP[norm(c)])))
      if (hi < 0) return setError('Couldn\'t find the header row. Keep the first row of the template (Receiver name, Receiver phone, …) or a “Receiver details” column.')
      const keys = grid[hi].map((h) => HEADER_MAP[norm(h)] ?? '')
      let data = grid.slice(hi + 1)
        .map((r, i) => ({ n: hi + i + 2, raw: expandDetails(Object.fromEntries(keys.map((k, j) => [k, String(r[j] ?? '').trim()]).filter(([k]) => k)) as Raw) }))
        .filter((r) => Object.values(r.raw).some((v) => v))
      const all = data.length
      const real = data.filter((r) => !/^example\b/i.test(r.raw.receiver_name ?? '')) // example row from older templates
      if (!real.length) {
        return setError(all
          ? 'The file only has the old template\'s EXAMPLE row. Download the template again (it now has 3 sample bookings that upload as-is), or type your bookings under the header row.'
          : 'No bookings found under the header row. Add one booking per row, then upload again.')
      }
      data.splice(0, data.length, ...real)
      if (data.length > MAX_ROWS) return setError(`That's ${data.length} rows. Upload at most ${MAX_ROWS} at a time.`)
      await check(data)
    } catch (e) {
      setError(`Couldn't read the file: ${(e as Error).message}`)
    }
  }

  // ───────── check every row and price it ─────────
  async function check(data: { n: number; raw: Raw }[], code = vendorCode) {
    setChecking(true)
    setRows(await checkMany(data, code))
    setChecking(false)
  }
  /** Step 2: change the file-wide vendor code and check every row again. */
  async function applyFileCode() {
    const c = normalizeCode(codeDraft)
    setVendorCode(c)
    if (rows) await check(rows.map((r) => ({ n: r.n, raw: r.raw })), c)
  }

  /** Edit one row in the "Check the rows" step: check it again with the new values and put it back. */
  async function saveRow(n: number, raw: Raw): Promise<Checked> {
    const [c] = await checkMany([{ n, raw }], vendorCode)
    setRows((rs) => (rs ?? []).map((r) => (r.n === n ? c : r)))
    return c
  }

  async function checkMany(data: { n: number; raw: Raw }[], code = vendorCode): Promise<Checked[]> {
    const rd: RateData = rates ?? { zones: [], cards: [], rules: [] }
    const st = settings
    // customers by vendor code (row's own code, else the file's)
    const vendors = await resolveCodes(data.map((d) => normalizeCode(d.raw.vendor_code) || normalizeCode(code)))
    // customers by phone, to link B2B accounts and dues
    const phones = [...new Set(data.flatMap((d) => [cleanPhone(d.raw.receiver_phone), cleanPhone(d.raw.sender_phone)]).filter((p) => p.length === 10))]
    const cust = new Map<string, string>()
    for (let i = 0; i < phones.length; i += 200) {
      const { data: cs } = await supabase.from('customers').select('id, phone').in('phone', phones.slice(i, i + 200))
      for (const c of (cs as { id: string; phone: string }[]) ?? []) cust.set(cleanPhone(c.phone), c.id)
    }
    const pins = [...new Set([...data.flatMap((d) => [d.raw.receiver_pincode, d.raw.sender_pincode, currentLocation?.pincode ?? '']),
      ...[...vendors.values()].map((v) => (v.pincode ?? '').replace(/\s/g, ''))].filter(isPin))]
    const pinInfo = new Map<string, { city: string; state: string }>()
    await pool(pins, 6, async (p) => { const i = await lookupPincode(p); if (i) pinInfo.set(p, { city: i.city, state: i.state }) })

    return data.map(({ n, raw }) => checkRow(n, raw, rd, st, currentLocation ?? null, pinInfo, cust, profile?.id ?? null, vendors, code))
  }

  const valid = useMemo(() => (rows ?? []).filter((r) => !r.errors.length), [rows])
  const bad = (rows ?? []).length - valid.length
  const sum = valid.reduce((a, r) => ({ total: a.total + r.total, boxes: a.boxes + r.boxes, kg: a.kg + r.weight }), { total: 0, boxes: 0, kg: 0 })
  const shown = (rows ?? []).filter((r) => !onlyProblems || r.errors.length || r.warnings.length)

  // ───────── create the bookings ─────────
  async function create() {
    if (!valid.length) return
    setRunning(true); setProgress(0)
    const res: Result[] = []
    let done = 0
    // Bookings are created one after another in the sheet's order, so their AWB numbers (and the
    // Shipments list) follow the same sequence. Boxes and payments are saved alongside, a few at a time.
    const follow = new Set<Promise<void>>()
    const after = async (r: (typeof valid)[number], data: { id: string; awb_number: string }) => {
      try {
        const each = Math.round((r.weight / r.boxes) * 1000) / 1000
        const { error: pe } = await supabase.from('parcels').insert(Array.from({ length: r.boxes }, (_, i) => ({
          shipment_id: data.id, piece_no: i + 1, description: r.row!.product_description,
          actual_weight: i === r.boxes - 1 ? Math.round((r.weight - each * (r.boxes - 1)) * 1000) / 1000 : each,
        })))
        if (pe) { await supabase.from('shipments').delete().eq('id', data.id); throw pe }
        if (r.received > 0) {
          const { error: payErr } = await supabase.from('payments').insert({ shipment_id: data.id, amount: r.received, method: r.method, notes: 'Received at booking (bulk upload)' })
          if (payErr) throw payErr
        }
        res.push({ n: r.n, ok: true, awb: data.awb_number, id: data.id })
      } catch (e) {
        res.push({ n: r.n, ok: false, error: (e as Error).message })
      }
      done++; setProgress(done)
    }
    for (const r of [...valid].sort((a, b) => a.n - b.n)) {
      const own = { third_party_carrier: null, third_party_awb: null }
      const rr = r.row as unknown as { third_party_carrier: string | null; third_party_awb: string | null }
      const carrierName = rr.third_party_carrier || settings?.default_carrier || 'India Post'
      const side = tp
        ? { is_third_party: true, third_party_carrier: carrierName, third_party_url: carrierTrackUrl(carrierName, rr.third_party_awb),
            carrier_booked_on: rr.third_party_awb ? new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10) : null }
        : own
      const { data, error } = await supabase.from('shipments').insert({ ...r.row!, ...side }).select('id, awb_number').single()
      if (error) { res.push({ n: r.n, ok: false, error: error.message }); done++; setProgress(done); continue }
      const job: Promise<void> = after(r, data as { id: string; awb_number: string }).then(() => { follow.delete(job) })
      follow.add(job)
      if (follow.size >= 4) await Promise.race(follow)
    }
    await Promise.all(follow)
    res.sort((a, b) => a.n - b.n)
    setResults(res); setRunning(false)
  }

  function downloadResults() {
    if (!results || !rows) return
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const byN = new Map(rows.map((r) => [r.n, r]))
    const lines = [['Row', 'Result', 'AWB', 'Vendor code', 'Customer', 'Receiver', 'Phone', 'PIN', 'Boxes', 'Weight kg', 'Total', 'Error'].join(',')]
    for (const r of results) {
      const c = byN.get(r.n)!
      lines.push([r.n, r.ok ? 'Created' : 'Failed', r.awb ?? '', c.vendor?.customer_code ?? '', c.vendor ? c.vendor.company || c.vendor.name : '', c.receiver.name, c.receiver.phone, c.receiver.pincode, c.boxes, c.weight, c.total, r.error ?? ''].map(esc).join(','))
    }
    for (const c of rows.filter((x) => x.errors.length)) lines.push([c.n, 'Skipped', '', normalizeCode(c.raw.vendor_code) || vendorCode, '', c.raw.receiver_name, c.raw.receiver_phone, c.raw.receiver_pincode, '', '', '', c.errors.join('; ')].map(esc).join(','))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['' + lines.join('\n')], { type: 'text/csv' }))
    a.download = `bulk-upload-results-${new Date().toISOString().slice(0, 10)}.csv`; a.click()
  }

  const reset = () => { setRows(null); setResults(null); setFileName(''); setError(''); setProgress(0); if (input.current) input.current.value = '' }
  const vendorRows = (rows ?? []).filter((r) => r.vendor)
  const vendorNames = [...new Set(vendorRows.map((r) => `${r.vendor!.customer_code} · ${r.vendor!.company || r.vendor!.name}`))]
  const created = (results ?? []).filter((r) => r.ok)
  const failed = (results ?? []).filter((r) => !r.ok)
  const step = results ? 3 : rows ? 2 : 1

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2">Bulk upload{tp && <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-semibold text-white">Third party</span>}</h1>
          <p className="text-sm text-slate-500">{tp ? 'Create many third-party bookings at once. Fill the Carrier and Carrier tracking ID columns.' : 'Create many bookings at once from an Excel or CSV file.'}</p>
        </div>
        {(rows || results) && <button className="btn-ghost shrink-0" onClick={reset}><RotateCcw size={16} /> <span className="hidden sm:inline">Start again</span></button>}
      </div>

      {/* steps */}
      <ol className="grid grid-cols-3 gap-2 text-xs sm:text-sm">
        {[['Fill the template', 'Template'], ['Check the rows', 'Check'], ['Bookings created', 'Done']].map(([t, short], i) => (
          <li key={t} className={`flex items-center gap-2 rounded-xl px-3 py-2.5 ring-1 ${step === i + 1 ? 'bg-brand-600 text-white ring-brand-600' : step > i + 1 ? 'bg-brand-50 text-brand-700 ring-brand-100' : 'bg-white text-slate-500 ring-slate-200'}`}>
            <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${step === i + 1 ? 'bg-white text-brand-700' : step > i + 1 ? 'bg-brand-600 text-white' : 'bg-slate-100'}`}>{step > i + 1 ? '✓' : i + 1}</span>
            <span className="truncate font-medium"><span className="hidden sm:inline">{t}</span><span className="sm:hidden">{short}</span></span>
          </li>
        ))}
      </ol>

      {/* ── step 1: template + upload ── */}
      {!rows && !results && (
        <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
          <div className="card space-y-4 p-5">
            <div>
              <h2 className="text-base font-semibold">1. Download the template</h2>
              <p className="mt-1 text-sm text-slate-500">One row per booking. Columns marked * are required; everything else is optional.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" onClick={downloadXlsx}><FileSpreadsheet size={16} /> Excel template</button>
              <button className="btn-ghost" onClick={downloadCsv}><Download size={16} /> CSV template</button>
            </div>
            <ul className="space-y-1.5 text-sm text-slate-600">
              <li>• <b>Required:</b> receiver name, phone (10 digits), address, PIN, boxes and weight.</li>
              <li>• <b>Vendor code</b> (optional): type it on the right for the whole file, or fill the Vendor code column per row. Those bookings go under that customer: sent from them and always billed to their account, so they show on the customer's page (To Pay becomes Credit).</li>
              <li>• <b>Sender blank</b> = sent from your branch ({currentLocation?.name ?? 'your location'}, PIN {currentLocation?.pincode ?? '—'}).</li>
              <li>• <b>Charges</b> come from your rate cards. Fill “Rate per kg” only to override.</li>
              <li>• <b>Payment</b> blank = To Pay (due). Prepaid = paid at the counter.</li>
              <li>• <b>Details in one cell?</b> Put “name, phone, address, PIN” in the <b>Receiver details</b> column (or straight in Receiver name). They're split into columns automatically.</li>
              <li>• The template has <b>3 sample bookings</b> that upload as-is, so you can try it. Replace them with your own before uploading for real.</li>
              <li>• Up to {MAX_ROWS} bookings per file. The Excel file has a “How to fill” sheet.</li>
            </ul>
          </div>

          <div
            onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) readFile(f) }}
            className={`card flex flex-col items-center justify-center gap-3 border-2 border-dashed p-8 text-center transition ${drag ? 'border-brand-500 bg-brand-50' : 'border-slate-300'}`}>
            {checking ? (
              <><Loader2 size={36} className="animate-spin text-brand-600" /><div className="font-medium">Checking {fileName}…</div><div className="text-sm text-slate-500">Looking up PIN codes and pricing each booking.</div></>
            ) : (
              <>
                <span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-600"><Upload size={26} /></span>
                <div>
                  <div className="text-base font-semibold">2. Upload the filled file</div>
                  <div className="text-sm text-slate-500">Drag it here, or choose it. Excel (.xlsx) or CSV.</div>
                </div>
                <div className="w-full max-w-sm rounded-xl bg-slate-50 p-3 text-left ring-1 ring-slate-200" onClick={(e) => e.stopPropagation()}>
                  <label className="block">
                    <span className="label">Vendor code <span className="font-normal text-slate-400">(optional, for the whole file)</span></span>
                    <input className="input font-mono uppercase" placeholder="e.g. ROJEE" value={vendorCode} maxLength={12}
                      onChange={(e) => setVendorCode(normalizeCode(e.target.value))} />
                  </label>
                  <div className="mt-1.5 min-h-[1.25rem] text-xs">
                    {!vendorCode ? <span className="text-slate-400">Blank = bookings are not tied to a customer (unless a row has its own code).</span>
                      : vendorHit === 'looking' ? <span className="text-slate-400">Looking up…</span>
                        : vendorHit ? <span className="flex items-center gap-1.5 font-medium text-violet-700"><Building2 size={13} /> {vendorHit.company || vendorHit.name}{vendorHit.customer_type && <span className="rounded bg-violet-100 px-1 text-[10px]">{vendorHit.customer_type}</span>}</span>
                          : <span className="flex items-center gap-1 text-red-600"><XCircle size={13} /> No customer has this code</span>}
                  </div>
                </div>
                <label className="btn-primary cursor-pointer">
                  <Upload size={16} /> Choose file
                  <input ref={input} type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f) }} />
                </label>
                {!rates && <p className="text-xs text-slate-400">Loading rate cards…</p>}
              </>
            )}
            {error && <p className="w-full rounded-lg bg-red-50 p-3 text-left text-sm text-red-700">{error}</p>}
          </div>
        </div>
      )}

      {/* ── step 2: check ── */}
      {rows && !results && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Ready to create" value={valid.length} tone="text-emerald-700" />
            <Stat label="Need fixing" value={bad} tone={bad ? 'text-red-600' : 'text-slate-400'} />
            <Stat label="Boxes · weight" value={`${sum.boxes} · ${Math.round(sum.kg * 10) / 10} kg`} />
            <Stat label="Total value" value={inr(sum.total)} hint="Estimate unless finalized" />
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-violet-50/70 px-4 py-3 text-sm ring-1 ring-violet-100">
            <Building2 size={18} className="shrink-0 text-violet-600" />
            <div className="min-w-0 flex-1">
              {vendorRows.length
                ? <><b>{vendorRows.length} of {rows.length}</b> rows booked under {vendorNames.length === 1 ? <b>{vendorNames[0]}</b> : <b>{vendorNames.length} customers</b>}
                    {vendorNames.length > 1 && <span className="block truncate text-xs text-slate-500">{vendorNames.join(' · ')}</span>}</>
                : <span className="text-slate-600">No vendor code: bookings are not tied to a customer.</span>}
            </div>
            <div className="flex items-center gap-2">
              <input className="input w-32 py-1.5 font-mono uppercase" placeholder={vendorCode || 'Vendor code'} maxLength={12} value={codeDraft}
                onChange={(e) => setCodeDraft(normalizeCode(e.target.value))} onKeyDown={(e) => e.key === 'Enter' && applyFileCode()} />
              <button className="btn-ghost btn-sm" disabled={checking || normalizeCode(codeDraft) === vendorCode} onClick={applyFileCode}>
                {checking ? <Loader2 size={14} className="animate-spin" /> : null}{codeDraft ? 'Apply to file' : vendorCode ? 'Remove code' : 'Apply'}
              </button>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
              <span className="truncate text-sm font-medium"><FileSpreadsheet size={15} className="mr-1 inline text-slate-400" />{fileName} · {rows.length} rows</span>
              <label className="ml-auto flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} /> Only rows with problems</label>
            </div>
            <div className="max-h-[60vh] overflow-auto">
              <table className="w-full min-w-[860px]">
                <thead className="sticky top-0 z-10"><tr>
                  <th className="th w-14">Row</th><th className="th">Receiver</th><th className="th">Route</th><th className="th">Boxes / kg</th>
                  <th className="th">Payment</th><th className="th text-right">Total</th><th className="th">Check</th><th className="th w-16" />
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map((r) => (
                    <tr key={r.n} className={`cursor-pointer hover:bg-slate-50 ${r.errors.length ? 'bg-red-50/40' : ''}`} onClick={() => setEditN(r.n)} title="Click to edit this booking">
                      <td className="td font-mono text-xs text-slate-500">{r.n}</td>
                      <td className="td max-w-[260px]"><div className="font-medium">{r.receiver.name || '—'}</div><div className="text-xs text-slate-500">{r.receiver.phone || 'no phone'} · PIN {r.receiver.pincode || '—'}</div><div className="truncate text-xs text-slate-400" title={r.receiver.address}>{r.receiver.address}</div></td>
                      <td className="td text-sm">{String(r.row?.sender_city ?? r.sender?.city ?? '—')} → {r.receiver.city || '—'} <span className="text-slate-400">{r.receiver.pincode}</span>
                        <div className="text-xs text-slate-400">{r.sender ? `from ${r.sender.name}` : 'from your branch'}</div>
                        {r.vendor && <span className="mt-1 inline-flex items-center gap-1 rounded bg-violet-50 px-1.5 py-px text-[10px] font-semibold text-violet-700 ring-1 ring-violet-100"><Building2 size={10} />{r.vendor.customer_code}</span>}</td>
                      <td className="td whitespace-nowrap">{r.boxes} · {r.weight || '—'} kg</td>
                      <td className="td whitespace-nowrap text-sm">{String(r.row?.payment_mode ?? r.raw.payment ?? '')}{r.received > 0 && <div className="text-xs text-emerald-700">paid {inr(r.received)}</div>}</td>
                      <td className="td whitespace-nowrap text-right tabular-nums">{r.total > 0 ? `${r.row?.invoice_finalized ? '' : '~'}${inr(r.total)}` : '—'}</td>
                      <td className="td text-xs">
                        {r.errors.map((e) => <div key={e} className="flex items-start gap-1 text-red-700"><XCircle size={13} className="mt-0.5 shrink-0" />{e}</div>)}
                        {r.warnings.map((w) => <div key={w} className="flex items-start gap-1 text-amber-700"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{w}</div>)}
                        {!r.errors.length && !r.warnings.length && <span className="flex items-center gap-1 text-emerald-700"><CheckCircle2 size={13} /> Ready</span>}
                      </td>
                      <td className="td" onClick={(e) => e.stopPropagation()}>
                        <div className="flex gap-0.5">
                          <button className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-ink" title="Edit this booking" onClick={() => setEditN(r.n)}><Pencil size={15} /></button>
                          <button className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600" title="Leave this row out" onClick={() => setRows(rows.filter((x) => x.n !== r.n))}><Trash2 size={15} /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!shown.length && <tr><td colSpan={8} className="p-8 text-center text-sm text-slate-400">No problems found.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          {editN !== null && rows && rows.some((r) => r.n === editN) && (
            <RowEditor key={editN} row={rows.find((r) => r.n === editN)!} tp={tp} defaultCarrier={settings?.default_carrier || 'India Post'}
              list={rows.map((r) => r.n)} onGo={setEditN} onSave={saveRow} onClose={() => setEditN(null)}
              onRemove={() => { const ns = rows.filter((x) => x.n !== editN); setRows(ns); setEditN(null) }} />
          )}

          <div className="sticky bottom-20 z-20 flex flex-wrap items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-sm text-white shadow-2xl lg:bottom-4">
            {running ? (
              <>
                <Loader2 size={18} className="animate-spin" />
                <span>Creating bookings… {progress} of {valid.length}</span>
                <div className="h-1.5 min-w-[120px] flex-1 overflow-hidden rounded-full bg-white/15"><div className="h-full bg-brand-400 transition-all" style={{ width: `${(progress / Math.max(1, valid.length)) * 100}%` }} /></div>
              </>
            ) : (
              <>
                <span className="min-w-0 flex-1">{bad ? <>{bad} row{bad > 1 ? 's' : ''} with problems will be <b>skipped</b>. Click a row to fix it, or remove it.</> : 'All rows look good.'}</span>
                <button className="btn bg-white text-ink hover:bg-slate-100" onClick={reset}>Cancel</button>
                <button className="btn-primary bg-brand-500 hover:bg-brand-400" disabled={!valid.length} onClick={create}>Create {valid.length} booking{valid.length === 1 ? '' : 's'}</button>
              </>
            )}
          </div>
        </>
      )}

      {/* ── step 3: results ── */}
      {results && (
        <>
          <div className={`flex flex-wrap items-center gap-4 rounded-2xl p-5 ${failed.length ? 'bg-amber-50 ring-1 ring-amber-200' : 'bg-emerald-50 ring-1 ring-emerald-200'}`}>
            <CheckCircle2 size={32} className={failed.length ? 'text-amber-600' : 'text-emerald-600'} />
            <div className="min-w-0 flex-1">
              <div className="text-lg font-semibold">{created.length} booking{created.length === 1 ? '' : 's'} created</div>
              <div className="text-sm text-slate-600">{failed.length ? `${failed.length} failed. ` : ''}{bad ? `${bad} skipped because of problems. ` : ''}Each has its own AWB and box labels.</div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className="btn-ghost" onClick={downloadResults}><Download size={16} /> Results (CSV)</button>
              <Link to="/shipments" className="btn-primary">Open Shipments</Link>
            </div>
          </div>
          <div className="card overflow-hidden">
            <ul className="divide-y divide-slate-100">
              {results.map((r) => {
                const c = rows!.find((x) => x.n === r.n)!
                return (
                  <li key={r.n} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <span className="w-12 font-mono text-xs text-slate-400">Row {r.n}</span>
                    {r.ok ? <CheckCircle2 size={17} className="text-emerald-600" /> : <XCircle size={17} className="text-red-600" />}
                    <span className="min-w-0 flex-1">
                      {r.ok ? <Link to={`/shipments/${r.id}`} className="font-mono font-semibold text-brand-600 hover:underline">{r.awb}</Link> : <span className="text-sm text-red-700">{r.error}</span>}
                      <span className="block truncate text-xs text-slate-500">{c.vendor && <b className="text-violet-700">{c.vendor.customer_code} · </b>}{c.receiver.name} · {c.receiver.city} {c.receiver.pincode} · {c.boxes} box{c.boxes > 1 ? 'es' : ''}</span>
                    </span>
                    {r.ok && (
                      <span className="flex gap-1.5">
                        <a className="btn-ghost btn-sm" href={`/shipments/${r.id}/label`} target="_blank" rel="noreferrer"><Tag size={13} /> Labels</a>
                        <a className="btn-ghost btn-sm" href={`/shipments/${r.id}/receipt`} target="_blank" rel="noreferrer">Receipt</a>
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        </>
      )}
    </div>
  )
}

function Stat({ label, value, hint, tone = '' }: { label: string; value: string | number; hint?: string; tone?: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`mt-1 text-lg font-semibold tabular-nums sm:text-xl ${tone}`}>{value}</div>
      {hint && <div className="text-[11px] text-slate-400">{hint}</div>}
    </div>
  )
}

// ───────── edit one row before creating ─────────
type Field = { key: string; label?: string; span?: 2 | 3; type?: 'num' | 'yesno' | 'textarea'; options?: readonly string[]; list?: readonly string[]; placeholder?: string }
const EDIT_GROUPS: { title: string; hint?: string; tp?: boolean; fields: Field[] }[] = [
  { title: 'Customer', hint: 'Books this row under that customer. Blank = the file\'s code.', fields: [
    { key: 'vendor_code', label: 'Vendor code', placeholder: 'file code / none' },
  ] },
  { title: 'Receiver', fields: [
    { key: 'receiver_name', label: 'Name', span: 2 }, { key: 'receiver_phone', label: 'Phone', placeholder: '10 digits' },
    { key: 'receiver_address', label: 'Address', span: 2 }, { key: 'receiver_pincode', label: 'PIN', placeholder: '6 digits' },
    { key: 'receiver_city', label: 'City', placeholder: 'from PIN' }, { key: 'receiver_state', label: 'State', placeholder: 'from PIN' },
    { key: 'receiver_company', label: 'Company' }, { key: 'receiver_gstin', label: 'GSTIN', span: 2 },
  ] },
  { title: 'Shipment', fields: [
    { key: 'boxes', label: 'Boxes', type: 'num' }, { key: 'weight_kg', label: 'Weight (kg)', type: 'num' }, { key: 'product', label: 'Product', options: PRODUCT_TYPES },
    { key: 'transport', label: 'Transport', options: MODES }, { key: 'service', label: 'Service', options: SERVICES }, { key: 'payment', label: 'Payment', options: PAYMENT_MODES },
    { key: 'cod_amount', label: 'COD amount (₹)', type: 'num' }, { key: 'pickup', label: 'Pickup', type: 'yesno' }, { key: 'delivery', label: 'Door delivery', type: 'yesno' },
    { key: 'customer_invoice_no', label: 'Customer invoice no' }, { key: 'notes', label: 'Notes', span: 2 },
  ] },
  { title: 'Carrier', tp: true, hint: 'Adding the tracking ID marks the booking "Booked with Carrier".', fields: [
    { key: 'carrier', label: 'Carrier', list: CARRIER_LIST }, { key: 'carrier_tracking_id', label: 'Carrier tracking ID' }, { key: 'carrier_cost', label: 'Carrier charges (₹)', type: 'num' },
  ] },
  { title: 'Sender', hint: 'Leave all blank to send from your branch.', fields: [
    { key: 'sender_name', label: 'Name', span: 2 }, { key: 'sender_phone', label: 'Phone' },
    { key: 'sender_address', label: 'Address', span: 2 }, { key: 'sender_pincode', label: 'PIN' },
    { key: 'sender_city', label: 'City', placeholder: 'from PIN' }, { key: 'sender_state', label: 'State', placeholder: 'from PIN' }, { key: 'sender_company', label: 'Company' },
  ] },
  { title: 'Charges', hint: 'Blank rate = rate card. Blank charges = none.', fields: [
    { key: 'rate_per_kg', label: 'Rate per kg (₹)', type: 'num', placeholder: 'rate card' }, { key: 'docket_charge', label: 'Docket (₹)', type: 'num' }, { key: 'fuel_surcharge_pct', label: 'Fuel surcharge %', type: 'num' },
    { key: 'pickup_charge', label: 'Pickup (₹)', type: 'num' }, { key: 'packaging_charge', label: 'Packaging (₹)', type: 'num' }, { key: 'handling_charge', label: 'Handling (₹)', type: 'num' },
    { key: 'cod_charge', label: 'COD charge (₹)', type: 'num' }, { key: 'extra_mile_charge', label: 'Extra-mile (₹)', type: 'num' }, { key: 'insurance_charge', label: 'Insurance (₹)', type: 'num' },
    { key: 'other_charges', label: 'Other (₹)', type: 'num' }, { key: 'gst_pct', label: 'GST %', type: 'num', placeholder: 'none' }, { key: 'discount', label: 'Discount (₹)', type: 'num' },
  ] },
  { title: 'Payment & invoice', fields: [
    { key: 'finalize', label: 'Finalize invoice', type: 'yesno' }, { key: 'amount_received', label: 'Amount received (₹)', type: 'num', placeholder: 'Prepaid = full' },
    { key: 'received_via', label: 'Received via', options: PAYMENT_METHODS },
  ] },
]

function RowEditor({ row, tp, defaultCarrier, list, onGo, onSave, onClose, onRemove }: {
  row: Checked; tp: boolean; defaultCarrier: string; list: number[]
  onGo: (n: number) => void; onSave: (n: number, raw: Raw) => Promise<Checked>; onClose: () => void; onRemove: () => void
}) {
  // the shortcut "details" cells are already split into the columns; edit the columns themselves
  const [raw, setRaw] = useState<Raw>(() => {
    const r = { ...row.raw }
    delete r.receiver_details; delete r.sender_details
    return r
  })
  const [shown, setShown] = useState<Checked>(row)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const set = (k: string, v: string) => { setRaw((r) => ({ ...r, [k]: v })); setDirty(true) }

  const i = list.indexOf(row.n)
  const prevN = i > 0 ? list[i - 1] : null
  const nextN = i < list.length - 1 ? list[i + 1] : null

  /** Check the edited values; returns true when the row is ready. */
  async function save(): Promise<boolean> {
    if (!dirty) return !shown.errors.length
    setSaving(true)
    const clean = { ...raw }
    delete clean._receiver_split; delete clean._sender_split // reviewed by hand now
    const c = await onSave(row.n, clean)
    setShown(c); setRaw(clean); setDirty(false); setSaving(false)
    return !c.errors.length
  }
  const go = async (n: number | null) => { if (await save()) { if (n === null) onClose(); else onGo(n) } }

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])

  const input = (f: Field) => {
    const v = raw[f.key] ?? ''
    if (f.type === 'yesno') {
      const on = yes(v)
      return (
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
          {['No', 'Yes'].map((o) => (
            <button key={o} type="button" onClick={() => set(f.key, o.toLowerCase())}
              className={`rounded-md py-1.5 text-sm font-medium ${(o === 'Yes') === on ? 'bg-white text-ink shadow-sm' : 'text-slate-500'}`}>{o}</button>
          ))}
        </div>
      )
    }
    if (f.options) {
      const opts = v && !f.options.some((o) => o.toLowerCase() === v.toLowerCase()) ? [...f.options, v] : f.options
      const cur = f.options.find((o) => o.toLowerCase() === v.toLowerCase()) ?? v
      return (
        <select className="input" value={cur} onChange={(e) => set(f.key, e.target.value)}>
          <option value="">Default</option>
          {opts.map((o) => <option key={o}>{o}</option>)}
        </select>
      )
    }
    return (
      <>
        <input className="input" value={v} inputMode={f.type === 'num' ? 'decimal' : undefined} list={f.list ? `dl-${f.key}` : undefined}
          placeholder={f.key === 'carrier' ? defaultCarrier : f.placeholder} onChange={(e) => set(f.key, e.target.value)} />
        {f.list && <datalist id={`dl-${f.key}`}>{f.list.map((o) => <option key={o} value={o} />)}</datalist>}
      </>
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30" onClick={onClose}>
      <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
          <div className="min-w-0">
            <div className="text-xs font-medium uppercase tracking-wide text-slate-400">Edit booking · row {row.n} ({i + 1} of {list.length})</div>
            <div className="truncate text-lg font-semibold">{raw.receiver_name || 'Receiver not set'}</div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button className="grid h-9 w-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30" disabled={prevN === null || saving} onClick={async () => { await save(); onGo(prevN!) }} title="Previous row"><ChevronLeft size={20} /></button>
            <button className="grid h-9 w-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30" disabled={nextN === null || saving} onClick={async () => { await save(); onGo(nextN!) }} title="Next row"><ChevronRight size={20} /></button>
            <button className="grid h-9 w-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" onClick={onClose} title="Close (Esc)"><X size={20} /></button>
          </div>
        </div>

        {/* result of the last check */}
        <div className={`border-b px-5 py-3 text-sm ${shown.errors.length ? 'bg-red-50' : dirty ? 'bg-slate-50' : 'bg-emerald-50/60'}`}>
          {dirty ? <span className="text-slate-600">Changes not checked yet. Press <b>Save</b> to check and update the total.</span> : <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`flex items-center gap-1.5 font-medium ${shown.errors.length ? 'text-red-700' : 'text-emerald-700'}`}>
                {shown.errors.length ? <><XCircle size={15} /> Needs fixing</> : <><CheckCircle2 size={15} /> Ready</>}
              </span>
              <span className="text-slate-600">{shown.boxes} box{shown.boxes === 1 ? '' : 'es'} · {shown.weight || '—'} kg · <b>{shown.total > 0 ? `${shown.row?.invoice_finalized ? '' : '~'}${inr(shown.total)}` : 'no price'}</b></span>
            </div>
            {shown.errors.map((e) => <div key={e} className="mt-1 flex items-start gap-1 text-xs text-red-700"><XCircle size={13} className="mt-0.5 shrink-0" />{e}</div>)}
            {shown.warnings.map((w) => <div key={w} className="mt-1 flex items-start gap-1 text-xs text-amber-700"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{w}</div>)}
          </>}
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {EDIT_GROUPS.filter((g) => !g.tp || tp).map((g) => (
            <section key={g.title}>
              <div className="mb-2 flex items-baseline justify-between gap-2 border-b pb-1">
                <h3 className={`text-sm font-semibold ${g.tp ? 'text-indigo-700' : 'text-ink'}`}>{g.title}</h3>
                {g.hint && <span className="text-xs text-slate-400">{g.hint}</span>}
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {g.fields.map((f) => (
                  <label key={f.key} className={`block ${f.span === 2 ? 'col-span-2' : f.span === 3 ? 'col-span-2 sm:col-span-3' : ''}`}>
                    <span className="label">{f.label}</span>{input(f)}
                  </label>
                ))}
              </div>
            </section>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t px-5 py-3">
          <button className="btn-ghost text-red-600" onClick={onRemove}><Trash2 size={15} /> Leave out</button>
          <span className="flex-1" />
          <button className="btn-ghost" disabled={saving || !dirty} onClick={save}>{saving ? <Loader2 size={15} className="animate-spin" /> : null} Save</button>
          {nextN !== null
            ? <button className="btn-primary" disabled={saving} onClick={() => go(nextN)}>Save &amp; next</button>
            : <button className="btn-primary" disabled={saving} onClick={() => go(null)}>Save &amp; close</button>}
        </div>
      </div>
    </div>
  )
}

// ───────── one row: validate, fill from PIN, price, build the insert ─────────
function checkRow(
  n: number, raw: Raw, rates: RateData, st: CompanySettings | null, loc: Location | null,
  pinInfo: Map<string, { city: string; state: string }>, cust: Map<string, string>, userId: string | null,
  vendors: Map<string, CodeCustomer> = new Map(), fileCode = '',
): Checked {
  const g = (k: string) => (raw[k] ?? '').trim()
  const errors: string[] = []; const warnings: string[] = []
  if (raw._receiver_split) warnings.push('Receiver split from one cell: check name / phone / address')
  if (raw._sender_split) warnings.push('Sender split from one cell: check it')

  // vendor code → the customer this booking belongs to
  const code = normalizeCode(g('vendor_code')) || normalizeCode(fileCode)
  const vendor = code ? vendors.get(code) ?? null : null
  if (code && !vendor) errors.push(`Unknown vendor code “${code}”: no customer has this code`)
  if (vendor && vendor.is_active === false) warnings.push(`Customer ${vendor.customer_code} is marked inactive`)

  // receiver
  const receiver: Party = {
    name: g('receiver_name'), company: g('receiver_company'), phone: cleanPhone(g('receiver_phone')), address: g('receiver_address'),
    pincode: g('receiver_pincode').replace(/\s/g, ''), city: g('receiver_city'), state: g('receiver_state'), gstin: g('receiver_gstin').toUpperCase(),
  }
  if (!receiver.name) errors.push('Receiver name missing')
  if (receiver.phone.length !== 10) errors.push('Receiver phone must be 10 digits')
  if (!receiver.address) errors.push('Receiver address missing')
  if (!isPin(receiver.pincode)) errors.push('Receiver PIN must be 6 digits')
  else {
    const i = pinInfo.get(receiver.pincode)
    if (!receiver.city) receiver.city = i?.city || ''
    if (!receiver.state) receiver.state = i?.state || ''
    if (!receiver.state) errors.push('Couldn\'t find the receiver state for this PIN: add it')
    if (!receiver.city) warnings.push('Receiver city not found: using the state')
  }
  if (!receiver.city) receiver.city = receiver.state || '-'

  // sender: filled columns win; else the vendor customer; else our branch
  const anySender = ['sender_name', 'sender_phone', 'sender_address', 'sender_pincode'].some((k) => g(k))
  let sender: Party | null = null
  const branchInfo = loc?.pincode ? pinInfo.get(loc.pincode) : undefined
  const branch: Party = {
    name: loc?.name ?? st?.company_name ?? 'Branch', company: st?.company_name ?? '', phone: loc?.phone || st?.phone || '-',
    address: loc?.address || st?.address || loc?.name || 'Branch', city: loc?.city || branchInfo?.city || '-', state: loc?.state || branchInfo?.state || '-',
    pincode: loc?.pincode ?? '', gstin: loc?.gstin ?? '',
  }
  if (!anySender && vendor) {
    // Sent from the vendor: their name, phone and GSTIN; their address when it has a valid PIN, else your branch's address
    const vPin = (vendor.pincode ?? '').replace(/\s/g, '')
    const own = isPin(vPin) && !!(vendor.address ?? '').trim()
    const vi = own ? pinInfo.get(vPin) : undefined
    sender = {
      ...(own ? { address: vendor.address!.trim(), pincode: vPin, city: vendor.city || vi?.city || '-', state: vendor.state || vi?.state || '' } : { address: branch.address, pincode: branch.pincode, city: branch.city, state: branch.state }),
      name: vendor.name, company: vendor.company ?? '', phone: cleanPhone(vendor.phone ?? '') || branch.phone, gstin: (vendor.gstin ?? '').toUpperCase(),
    }
    if (!isPin(sender.pincode)) errors.push(`Customer ${vendor.customer_code} has no address PIN and your location has none: add one`)
    else if (!sender.state) errors.push(`Couldn't find the state for ${vendor.customer_code}'s PIN: add it to the customer`)
    else if (sender.pincode === receiver.pincode) errors.push('Sender (vendor) and receiver PIN are the same')
  } else if (anySender) {
    sender = {
      name: g('sender_name'), company: g('sender_company'), phone: cleanPhone(g('sender_phone')), address: g('sender_address'),
      pincode: g('sender_pincode').replace(/\s/g, ''), city: g('sender_city'), state: g('sender_state'), gstin: g('sender_gstin').toUpperCase(),
    }
    if (!sender.name) errors.push('Sender name missing (or leave all sender columns blank)')
    if (sender.phone.length !== 10) errors.push('Sender phone must be 10 digits')
    if (!sender.address) errors.push('Sender address missing')
    if (!isPin(sender.pincode)) errors.push('Sender PIN must be 6 digits')
    else {
      const i = pinInfo.get(sender.pincode)
      if (!sender.city) sender.city = i?.city || sender.state || '-'
      if (!sender.state) sender.state = i?.state || ''
      if (!sender.state) errors.push('Couldn\'t find the sender state for this PIN: add it')
      if (sender.pincode === receiver.pincode) errors.push('Sender and receiver PIN are the same')
    }
  } else if (!loc?.pincode) errors.push('Your location has no PIN: fill the sender columns, or set the PIN in Business Settings')
  const s: Party = sender ?? branch

  // parcel
  const boxes = g('boxes') ? Math.floor(num(g('boxes'))) : 1
  if (!(boxes >= 1)) errors.push('Boxes must be 1 or more')
  const weight = num(g('weight_kg'))
  if (!(weight > 0)) errors.push('Weight missing')
  const product = pick(PRODUCT_TYPES, g('product'), 'Parcel / Box') ?? (warnings.push(`Product “${g('product')}” not in the list: saved as Other`), 'Other')
  const transport = pick(MODES, g('transport'), 'Air'); if (!transport) errors.push(`Transport must be one of ${MODES.join(', ')}`)
  const service = pick(SERVICES, g('service'), 'Express'); if (!service) errors.push(`Service must be one of ${SERVICES.join(', ')}`)
  // vendor bookings go on the customer's account (Credit) unless the Payment column says otherwise
  const defPay = (vendor && (PAYMENT_MODES as readonly string[]).includes('Credit') ? 'Credit' : 'To Pay') as (typeof PAYMENT_MODES)[number]
  let payment = pick(PAYMENT_MODES, g('payment'), defPay); if (!payment) errors.push(`Payment must be one of ${PAYMENT_MODES.join(', ')}`)
  // A vendor booking always belongs to that customer's account, so "To Pay" (receiver pays) becomes Credit.
  if (vendor && payment === 'To Pay') {
    payment = defPay
    warnings.push(`Booked under ${vendor.customer_code}: billed to their account (${defPay}) instead of To Pay`)
  }
  const cod = g('cod_amount') ? num(g('cod_amount')) : 0
  if (payment === 'COD' && !(cod > 0)) errors.push('COD amount missing')
  const pickup = yes(g('pickup')); const delivery = yes(g('delivery')); const finalize = yes(g('finalize'))
  const method = pick(PAYMENT_METHODS, g('received_via'), 'Cash') ?? 'Cash'

  // who pays
  const toPay = payment === 'To Pay'
  const receiverCust = cust.get(receiver.phone) ?? null
  const senderCust = vendor ? vendor.id : sender ? cust.get(sender.phone) ?? null : null
  const billedId = vendor ? vendor.id : toPay ? receiverCust : senderCust // vendor rows: always the vendor's account
  if (payment === 'Credit' && !billedId) errors.push('Credit needs the sender saved as a customer (match by phone)')
  const bill = toPay && !vendor ? receiver : s

  // price
  let total = 0
  let chargeRow: Record<string, number> = { gst_pct: 0, fuel_surcharge_pct: 0 }
  let billW = chargeableWeight(weight > 0 ? weight : 0, 0)
  if (weight > 0 && st && isPin(receiver.pincode) && isPin(s.pincode)) {
    const defaults = { docket: Number(st.default_docket_charge ?? 0), fuel: Number(st.default_fuel_pct ?? 0) }
    const q = quote(rates, {
      originPin: s.pincode, originState: s.state, destPin: receiver.pincode, destState: receiver.state,
      mode: transport ?? 'Air', service: service ?? 'Express', weight: billW, boxes: Math.max(1, boxes), pickup, delivery,
      cod: payment === 'COD', codAmount: cod, fragile: false, declared: 0, defaults,
    })
    const manualRate = g('rate_per_kg') ? num(g('rate_per_kg')) : NaN
    if (g('rate_per_kg') && !(manualRate >= 0)) errors.push('Rate per kg is not a number')
    if (!q.card && !(manualRate >= 0)) warnings.push('No rate card matched: saved without freight (add a rate later)')
    const over = (k: string) => (g(k) ? num(g(k)) : NaN)
    // Bulk upload only prices the weight (rate/kg × chargeable weight, with the rate card's minimum freight).
    // Every other charge is taken from its column; a blank column means no charge (no automatic docket, fuel, pickup, rules…).
    const EXTRA = ['docket_charge', 'fuel_surcharge_pct', 'pickup_charge', 'packaging_charge', 'handling_charge', 'cod_charge', 'extra_mile_charge', 'insurance_charge', 'other_charges', 'carrier_cost'] as const
    for (const k of [...EXTRA, 'discount', 'gst_pct']) if (g(k) && !(over(k) >= 0)) errors.push(`${k.replace(/_/g, ' ')} is not a number`)
    const used: Record<string, number> = {
      rate_per_kg: manualRate >= 0 ? manualRate : q.charges.rate_per_kg,
      ...Object.fromEntries(EXTRA.map((k) => [k, over(k) >= 0 ? over(k) : 0])),
      gst_pct: over('gst_pct') >= 0 ? over('gst_pct') : 0, // GST only when the GST % column is filled
    }
    if (!(manualRate >= 0)) billW = q.billWeight
    const base = Object.fromEntries(CHARGE_KEYS.map((k) => [k, 0])) as unknown as ChargeFields
    const c = computeCharges({ ...base, ...used, discount: over('discount') >= 0 ? over('discount') : 0 }, billW,
      !!bill.state && bill.state === (st.state || loc?.state), manualRate >= 0 ? 0 : q.minFreight)
    chargeRow = Object.fromEntries(CHARGE_KEYS.map((k) => [k, c[k] ?? 0]))
    total = c.total_amount
  }
  if (finalize && !(total > 0)) errors.push('Finalize = yes, but there is no price (add a rate)')
  const recRaw = g('amount_received')
  let received = recRaw ? num(recRaw) : payment === 'Prepaid' ? total : 0
  if (recRaw && !(received >= 0)) { errors.push('Amount received is not a number'); received = 0 }
  if (received > total && total > 0) { warnings.push('Amount received is more than the total: capped'); received = total }

  const row = errors.length ? undefined : {
    location_id: loc?.id ?? null, is_quick: true, needs_review: !sender || !finalize,
    sender_name: s.name, sender_company: s.company || null, sender_phone: s.phone, sender_address: s.address, sender_city: s.city,
    sender_state: s.state, sender_pincode: s.pincode, sender_gstin: s.gstin || null, sender_customer_id: senderCust,
    receiver_name: receiver.name, receiver_company: receiver.company || null, receiver_phone: receiver.phone, receiver_address: receiver.address,
    receiver_city: receiver.city, receiver_state: receiver.state, receiver_pincode: receiver.pincode, receiver_gstin: receiver.gstin || null,
    receiver_customer_id: receiverCust,
    bill_to: toPay && !vendor ? 'receiver' : 'sender', billed_customer_id: billedId,
    billing_name: bill.name, billing_company: bill.company || null, billing_phone: bill.phone, billing_address: bill.address,
    billing_city: bill.city, billing_state: bill.state, billing_pincode: bill.pincode, billing_gstin: bill.gstin || null,
    shipping_same_as_receiver: true, shipping_name: receiver.name, shipping_phone: receiver.phone, shipping_address: receiver.address,
    shipping_city: receiver.city, shipping_state: receiver.state, shipping_pincode: receiver.pincode,
    product_description: product, product_category: product, content_type: product === 'Documents' ? 'Document' : 'Non-Document',
    pickup_required: pickup, delivery_required: delivery, transport_mode: transport, service_type: service, payment_mode: payment,
    cod_amount: payment === 'COD' ? cod : 0, pieces: boxes, actual_weight: weight, chargeable_weight: billW,
    chargeable_weight_manual: !!g('rate_per_kg'), customer_invoice_no: g('customer_invoice_no') || null,
    // Carrier columns (only used when uploading in third-party mode)
    third_party_carrier: g('carrier') || null, third_party_awb: g('carrier_tracking_id').toUpperCase() || null,
    ...chargeRow,
    invoice_finalized: finalize, finalized_at: finalize ? new Date().toISOString() : null, finalized_by: finalize ? userId : null,
    notes: ['Bulk upload', vendor ? `vendor ${vendor.customer_code}` : '', g('notes')].filter(Boolean).join(': '),
  }
  return { n, raw, errors, warnings, row, boxes: Math.max(1, boxes || 1), weight: weight > 0 ? weight : 0, total, received, method, receiver, sender, vendor }
}