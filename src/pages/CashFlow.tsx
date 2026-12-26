// /home/claude/cargoflow/src/pages/CashFlow.tsx
// Cash flow — ledger-style redesign.
//  • Dark "balance" hero: net for the period, money in/out, a diverging daily chart, and Cash / UPI / Other tiles that act as filters
//  • Sticky filter bar: method, paid through (QR / link), in/out, recorded by, source, search ( "/" focuses search )
//  • Ledger: full-width table on desktop, day-grouped list on phones; click any entry for full details + history
//  • Multi-select in the ledger (click, shift-click for a range, tick a day or everything) with a live total bar
//  • Panels: who collected what (cash hand-over check), money still to pay out, top categories
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowDownLeft, ArrowUpRight, Banknote, CreditCard, Check, ChevronRight, Copy, Download, ExternalLink, Landmark, Pencil, Plane, Plus,
  ListChecks, QrCode, ReceiptText, Search, Smartphone, Trash2, UserRound, Wallet, X,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useNetwork } from '../lib/network'
import { useAuth } from '../context/AuthContext'
import { fmtDate, fmtDateTime, inr } from '../lib/charges'
import { CASH_IN_CATEGORIES, CASH_OUT_CATEGORIES, PAYMENT_METHODS, type CashEntry } from '../lib/types'
import { Drawer } from '../components/settings-ui'

// ───────────────────────── types & helpers ─────────────────────────

/**
 * cash_entries row plus who created / last edited it.
 * created_by_name is stamped by the database (migration 20261219_cash_entries_recorded_by.sql);
 * activity_log (entity = 'cash_entry') is the fallback and the source of edit history.
 * by === undefined → no record at all; by === null → done by the system.
 */
type Row = CashEntry & {
  created_at?: string; created_by?: string | null; created_by_name?: string | null
  by?: string | null; by_at?: string; edited_by?: string | null; edited_at?: string
}
/** activity_log row (same table as pages/ActivityLog.tsx) */
type Act = { id: number; at: string; user_name: string | null; action: string; entity_id: string; summary: string | null; changes: Record<string, unknown> | null }

type Preset = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'lastmonth' | 'custom'
const PRESETS: Record<Preset, string> = { today: 'Today', yesterday: 'Yesterday', '7d': '7 days', '30d': '30 days', month: 'This month', lastmonth: 'Last month', custom: 'Custom' }
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
function range(p: Preset, f: string, t: string): [string, string] {
  const n = new Date(), day = 864e5
  return {
    today: [iso(n), iso(n)], yesterday: [iso(new Date(+n - day)), iso(new Date(+n - day))], '7d': [iso(new Date(+n - 6 * day)), iso(n)], '30d': [iso(new Date(+n - 29 * day)), iso(n)],
    month: [iso(new Date(n.getFullYear(), n.getMonth(), 1)), iso(n)],
    lastmonth: [iso(new Date(n.getFullYear(), n.getMonth() - 1, 1)), iso(new Date(n.getFullYear(), n.getMonth(), 0))],
    custom: [f, t],
  }[p] as [string, string]
}

const SOURCE: Record<CashEntry['source'], { label: string; cls: string }> = {
  booking_payment: { label: 'Booking', cls: 'bg-sky-50 text-sky-700 ring-sky-200' },
  manual: { label: 'Manual', cls: 'bg-slate-50 text-slate-600 ring-slate-200' },
  payment_note: { label: 'Payment note', cls: 'bg-violet-50 text-violet-700 ring-violet-200' },
  docket: { label: 'Docket', cls: 'bg-amber-50 text-amber-800 ring-amber-200' },
  expense_note: { label: 'Expense note', cls: 'bg-orange-50 text-orange-700 ring-orange-200' },
  team_payment: { label: 'Given to team', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
}

// Every entry falls into Cash, UPI, Razorpay or Other (bank transfer, card, cheque…).
// Razorpay = paid online through Razorpay (UPI QR or payment link), whatever the customer paid with,
// e.g. "UPI · Razorpay QR" or "Card · Razorpay link" (labels from migration 034). UPI = UPI taken by our staff.
const METHOD_GROUPS = ['Cash', 'UPI', 'Razorpay', 'Other'] as const
type MethodGroup = (typeof METHOD_GROUPS)[number]
const methodGroup = (m?: string | null): MethodGroup => {
  const x = (m ?? '').trim().toLowerCase()
  if (x.includes('razorpay')) return 'Razorpay'
  return x === 'cash' ? 'Cash' : x === 'upi' || x.startsWith('upi ') || x.startsWith('upi·') ? 'UPI' : 'Other'
}
const METHOD_ICON = { Cash: Banknote, UPI: Smartphone, Razorpay: CreditCard, Other: Landmark } as const

// How the money came in (from the method label, migrations 034 + 20261226):
//  quick_qr = UPI taken at Quick Booking ("UPI · Quick booking QR"), rzp_qr = Razorpay UPI QR, rzp_link = Razorpay payment link
type Channel = 'qr' | 'quick_qr' | 'rzp_qr' | 'rzp_link' | 'manual'
const CHANNELS: [Channel, string][] = [
  ['qr', 'QR payments (all)'], ['quick_qr', 'Quick booking QR'], ['rzp_qr', 'Razorpay UPI QR'], ['rzp_link', 'Razorpay payment link'], ['manual', 'Not QR / online'],
]
const channelOf = (m?: string | null): Exclude<Channel, 'qr'> => {
  const x = m ?? ''
  if (/quick booking qr/i.test(x)) return 'quick_qr'
  if (/razorpay qr/i.test(x)) return 'rzp_qr'
  if (/razorpay|payment link/i.test(x)) return 'rzp_link'
  return 'manual'
}
/** Method filter: Cash / UPI / Other by group, or QR = any QR payment. */
const methodMatch = (m: string | null | undefined, f: '' | MethodGroup) => !f || methodGroup(m) === f
function viaMatch(m: string | null | undefined, via: '' | Channel) {
  if (!via) return true
  const c = channelOf(m)
  return via === 'qr' ? c === 'quick_qr' || c === 'rzp_qr' : c === via
}
const METHOD_CHIP: Record<MethodGroup, string> = { Cash: 'bg-emerald-50 text-emerald-700 ring-emerald-200', UPI: 'bg-violet-50 text-violet-700 ring-violet-200', Razorpay: 'bg-blue-50 text-blue-700 ring-blue-200', Other: 'bg-sky-50 text-sky-700 ring-sky-200' }
const METHOD_DOT: Record<MethodGroup, string> = { Cash: 'bg-emerald-100 text-emerald-700', UPI: 'bg-violet-100 text-violet-700', Razorpay: 'bg-blue-100 text-blue-700', Other: 'bg-sky-100 text-sky-700' }
const METHOD_SOLID: Record<MethodGroup, string> = { Cash: 'bg-emerald-600 text-white', UPI: 'bg-violet-600 text-white', Razorpay: 'bg-blue-600 text-white', Other: 'bg-sky-600 text-white' }

// Who recorded the entry
const NO_USER = '__none', SYSTEM = '__system', ONLINE = '__online'
const isOnline = (r: Row) => /razorpay|online|payment link/i.test(`${r.method ?? ''}`) // inserted by the payment webhook
const userKey = (r: Row) => (r.by ? r.by : isOnline(r) ? ONLINE : r.by === undefined ? NO_USER : SYSTEM)
const userName = (r: Row) => (r.by ? r.by : isOnline(r) ? 'Razorpay (online)' : r.by === undefined ? 'Not recorded' : 'System')
const isPerson = (k: string) => k !== NO_USER && k !== SYSTEM && k !== ONLINE
const recordedAt = (r: Row) => r.by_at ?? r.created_at
const initials = (s: string) => s.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?'
const AVATAR_TONES = ['bg-sky-100 text-sky-700', 'bg-emerald-100 text-emerald-700', 'bg-violet-100 text-violet-700', 'bg-amber-100 text-amber-800', 'bg-rose-100 text-rose-700', 'bg-teal-100 text-teal-700']
const avatarTone = (k: string) => (!isPerson(k) ? 'bg-slate-100 text-slate-400' : AVATAR_TONES[[...k].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_TONES.length])

const fmtTime = (ts?: string) => (ts ? new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '')
const dayTitle = (d: string) => {
  const today = iso(new Date()), yest = iso(new Date(Date.now() - 864e5))
  const nice = new Date(`${d}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })
  return d === today ? `Today · ${nice}` : d === yest ? `Yesterday · ${nice}` : nice
}
const netTxt = (n: number) => `${n < 0 ? '−' : n > 0 ? '+' : ''}${inr(Math.abs(n))}`
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`
const HIDE_FIELDS = new Set(['updated_at', 'created_at', 'finalized_by', 'created_by', 'created_by_name'])
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v))
const VERB: Record<string, string> = { created: 'created this entry', updated: 'edited', deleted: 'deleted', printed: 'printed' }
const PAGE = 80

/** Looks up who created / last edited each entry in activity_log. Ids go in small batches to keep URLs short. */
async function attachWho(list: Row[]): Promise<Row[]> {
  const ids = list.map((r) => String(r.id))
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += 150) chunks.push(ids.slice(i, i + 150))
  const res = await Promise.all(chunks.map((c) => supabase.from('activity_log').select('entity_id, action, user_name, at')
    .eq('entity', 'cash_entry').in('action', ['created', 'updated']).in('entity_id', c).order('at', { ascending: true })))
  const who = new Map<string, { by?: string | null; byAt?: string; ed?: string | null; edAt?: string }>()
  for (const { data } of res) {
    for (const a of (data as Pick<Act, 'entity_id' | 'action' | 'user_name' | 'at'>[]) ?? []) {
      const w = who.get(String(a.entity_id)) ?? {}
      if (a.action === 'created') { w.by = a.user_name; w.byAt = a.at } else { w.ed = a.user_name; w.edAt = a.at }
      who.set(String(a.entity_id), w)
    }
  }
  return list.map((r) => {
    const w = who.get(String(r.id))
    const by = r.created_by_name ? r.created_by_name : w?.byAt ? w.by : r.created_by ? null : undefined
    return { ...r, by, by_at: w?.byAt ?? r.created_at, edited_by: w?.ed, edited_at: w?.edAt }
  })
}

// ───────────────────────── small UI pieces ─────────────────────────

function Avatar({ r, size = 'h-6 w-6 text-[10px]' }: { r: Row; size?: string }) {
  const k = userKey(r)
  return <span className={`grid shrink-0 place-items-center rounded-full font-semibold ${size} ${avatarTone(k)}`} title={userName(r)}>{isPerson(k) ? initials(userName(r)) : <UserRound size={12} />}</span>
}

function MethodChip({ method, small }: { method?: string | null; small?: boolean }) {
  const g = methodGroup(method), I = METHOD_ICON[g]
  return (
    <span className={`inline-flex items-center gap-1 rounded-full font-medium ring-1 ${METHOD_CHIP[g]} ${small ? 'px-1.5 py-px text-[10px]' : 'px-2 py-0.5 text-xs'}`}>
      {/qr/i.test(method ?? '') ? <QrCode size={small ? 10 : 12} /> : <I size={small ? 10 : 12} />}{method || g}
    </span>
  )
}

/** Square checkbox (span, so it can sit inside a row button). */
function Tick({ on, partial, onClick, className = '' }: { on: boolean; partial?: boolean; onClick: (e: MouseEvent) => void; className?: string }) {
  return (
    <span role="checkbox" aria-checked={partial && !on ? 'mixed' : on} tabIndex={-1}
      onClick={(e) => { e.stopPropagation(); onClick(e) }} onMouseDown={(e) => e.shiftKey && e.preventDefault()}
      className={`grid h-5 w-5 shrink-0 cursor-pointer place-items-center rounded-md border transition ${on || partial ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white hover:border-slate-500'} ${className}`}>
      {on ? <Check size={13} strokeWidth={3} /> : partial ? <span className="h-0.5 w-2.5 rounded bg-white" /> : null}
    </span>
  )
}

/** Pill-style single-choice control. */
function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: readonly (readonly [T, ReactNode])[] }) {
  return (
    <div className="inline-flex shrink-0 rounded-xl bg-slate-100 p-0.5 text-sm">
      {options.map(([k, l]) => (
        <button key={k || 'all'} type="button" onClick={() => onChange(k)}
          className={`flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 font-medium transition ${value === k ? 'bg-white text-ink shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-700'}`}>{l}</button>
      ))}
    </div>
  )
}

function Panel({ title, hint, right, children, className = '' }: { title: string; hint?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80 ${className}`}>
      <header className="flex items-start justify-between gap-3 px-4 pb-2 pt-4 sm:px-5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          {hint && <p className="mt-0.5 text-xs text-slate-400">{hint}</p>}
        </div>
        {right}
      </header>
      {children}
    </section>
  )
}

/** Diverging daily chart: money in grows up, money out grows down from the centre line. */
function FlowChart({ days }: { days: [string, { in: number; out: number }][] }) {
  if (!days.length) return <div className="grid h-full min-h-44 place-items-center text-sm text-white/40">No money moved in this period</div>
  const max = Math.max(1, ...days.flatMap(([, v]) => [v.in, v.out]))
  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex items-center justify-between text-xs text-white/50">
        <span className="font-medium uppercase tracking-[0.12em]">Daily flow</span>
        <span className="flex gap-3">
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-400" />In</span>
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-rose-400" />Out</span>
        </span>
      </div>
      <div className="flex min-h-44 flex-1 gap-[3px]">
        {days.map(([d, v]) => (
          <div key={d} className="group relative flex flex-1 flex-col">
            <div className="flex flex-1 items-end justify-center">
              <div className="w-full max-w-[14px] rounded-t-[3px] bg-emerald-400 transition group-hover:bg-emerald-300" style={{ height: `${(v.in / max) * 100}%`, minHeight: v.in ? 2 : 0 }} />
            </div>
            <div className="h-px bg-white/20" />
            <div className="flex flex-1 items-start justify-center">
              <div className="w-full max-w-[14px] rounded-b-[3px] bg-rose-400/90 transition group-hover:bg-rose-300" style={{ height: `${(v.out / max) * 100}%`, minHeight: v.out ? 2 : 0 }} />
            </div>
            <div className="pointer-events-none absolute left-1/2 top-0 z-10 hidden -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-xs text-ink shadow-lg group-hover:block">
              <div className="font-semibold">{fmtDate(d)}</div>
              <div className="text-emerald-700">In {inr(v.in)}</div>
              <div className="text-rose-700">Out {inr(v.out)}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-white/40"><span>{fmtDate(days[0][0])}</span><span>{fmtDate(days[days.length - 1][0])}</span></div>
    </div>
  )
}

function History({ id }: { id: string | number }) {
  const [hist, setHist] = useState<Act[] | null>(null)
  useEffect(() => {
    supabase.from('activity_log').select('id, at, user_name, action, entity_id, summary, changes')
      .eq('entity', 'cash_entry').eq('entity_id', String(id)).order('at', { ascending: false }).limit(20)
      .then(({ data }) => setHist((data as Act[]) ?? []))
  }, [id])
  if (!hist) return <p className="text-xs text-slate-400">Loading history…</p>
  if (!hist.length) return <p className="text-xs text-slate-400">No edits recorded for this entry.</p>
  return (
    <ol className="relative space-y-3 border-l border-slate-200 pl-4">
      {hist.map((h) => {
        const diffs = h.action === 'updated' && h.changes ? Object.entries(h.changes).filter(([k]) => !HIDE_FIELDS.has(k)) : []
        return (
          <li key={h.id} className="relative text-xs">
            <span className={`absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-2 ring-white ${h.action === 'created' ? 'bg-emerald-500' : h.action === 'deleted' ? 'bg-red-500' : 'bg-sky-500'}`} />
            <div className="flex flex-wrap justify-between gap-x-2">
              <span><b className="text-ink">{h.user_name ?? 'System'}</b> <span className="text-slate-500">{VERB[h.action] ?? h.action}</span></span>
              <span className="text-slate-400">{fmtDateTime(h.at)}</span>
            </div>
            {diffs.length > 0 && (
              <ul className="mt-1.5 space-y-0.5 rounded-lg bg-slate-50 p-2">
                {diffs.map(([k, v]) => (
                  <li key={k} className="break-all">
                    <span className="capitalize text-slate-500">{k.replace(/_/g, ' ')}</span>{' '}
                    <span className="text-red-600 line-through decoration-red-300">{show((v as { from?: unknown })?.from)}</span>{' → '}
                    <span className="font-medium text-emerald-700">{show((v as { to?: unknown })?.to)}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        )
      })}
    </ol>
  )
}

// ───────────────────────── drawers ─────────────────────────

/** Read-only view of any entry, with Edit for manual ones. */
function EntryDetail({ r, canEdit, onEdit, onClose }: { r: Row; canEdit: boolean; onEdit: () => void; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const inn = r.direction === 'in'
  const editable = canEdit && r.source === 'manual'
  const Field = ({ label, children }: { label: string; children: ReactNode }) => (
    <div className="min-w-0"><dt className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</dt><dd className="mt-0.5 break-words text-sm text-ink">{children}</dd></div>
  )
  return (
    <Drawer title={inn ? 'Money in' : 'Money out'} subtitle={`${r.category} · ${fmtDate(r.entry_date)}`} onClose={onClose}
      footer={<>
        <button className="btn-ghost mr-auto" onClick={onClose}>Close</button>
        {editable && <button className="btn-primary" onClick={onEdit}><Pencil size={15} /> Edit entry</button>}
      </>}>
      <div className={`rounded-2xl p-5 ${inn ? 'bg-gradient-to-br from-emerald-50 to-white ring-1 ring-emerald-100' : 'bg-gradient-to-br from-rose-50 to-white ring-1 ring-rose-100'}`}>
        <div className="flex items-center justify-between">
          <span className={`grid h-10 w-10 place-items-center rounded-full ${inn ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`}>{inn ? <ArrowDownLeft size={20} /> : <ArrowUpRight size={20} />}</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${SOURCE[r.source].cls}`}>{SOURCE[r.source].label}</span>
        </div>
        <div className={`mt-4 text-4xl font-bold tabular-nums tracking-tight ${inn ? 'text-emerald-800' : 'text-rose-800'}`}>{inn ? '+' : '−'}{inr(r.amount)}</div>
        <div className="mt-1 text-sm text-slate-500">{inn ? 'Received from' : 'Paid to'} <b className="text-ink">{r.party || '—'}</b></div>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
        <Field label="Method"><MethodChip method={r.method} /></Field>
        <Field label="Date">{fmtDate(r.entry_date)}{recordedAt(r) && <span className="text-slate-400"> · {fmtTime(recordedAt(r))}</span>}</Field>
        <Field label="Reference / UTR">
          {r.reference ? (
            <button className="group inline-flex max-w-full items-center gap-1.5 font-mono text-sm hover:text-brand-700"
              onClick={async () => { await navigator.clipboard?.writeText(r.reference!); setCopied(true); setTimeout(() => setCopied(false), 1200) }}>
              <span className="truncate">{r.reference}</span>{copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} className="text-slate-300 group-hover:text-brand-600" />}
            </button>
          ) : '—'}
        </Field>
        <Field label="Category">{r.category}</Field>
        <div className="col-span-2"><Field label="Description">{r.description || '—'}</Field></div>
        {r.shipment_id && (
          <div className="col-span-2">
            <Link to={`/shipments/${r.shipment_id}`} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-sm font-medium text-brand-700 ring-1 ring-slate-200 hover:bg-white">
              Open the shipment <ExternalLink size={15} />
            </Link>
          </div>
        )}
      </dl>

      <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200/70">
        <div className="flex items-center gap-3">
          <Avatar r={r} size="h-10 w-10 text-sm" />
          <div className="min-w-0">
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{r.direction === 'in' ? 'Received by' : 'Paid by'}</div>
            <div className={`truncate text-sm font-semibold ${isPerson(userKey(r)) ? 'text-ink' : 'text-slate-400'}`}>{userName(r)}</div>
            {recordedAt(r) && <div className="text-xs text-slate-500">{fmtDateTime(recordedAt(r)!)}</div>}
          </div>
        </div>
        {r.edited_at && <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Last edited by <b>{r.edited_by ?? 'System'}</b> · {fmtDateTime(r.edited_at)}</div>}
      </div>

      <div>
        <div className="mb-2 text-[11px] font-medium uppercase tracking-wide text-slate-400">History</div>
        <History id={r.id} />
      </div>
    </Drawer>
  )
}

/** Add / edit a manual entry. */
function EntryForm({ entry, onClose, onDone }: { entry: Partial<Row>; onClose: () => void; onDone: () => void }) {
  const { tp } = useNetwork()
  const [e, setE] = useState({
    direction: entry.direction ?? 'out', amount: String(entry.amount ?? ''), entry_date: entry.entry_date ?? iso(new Date()),
    category: entry.category ?? '', method: entry.method ?? 'Cash', party: entry.party ?? '', reference: entry.reference ?? '', description: entry.description ?? '',
  })
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const cats = e.direction === 'in' ? CASH_IN_CATEGORIES : CASH_OUT_CATEGORIES
  const inn = e.direction === 'in'
  async function save() {
    if (!(Number(e.amount) > 0)) return setError('Enter an amount')
    if (!e.category) return setError('Choose a category')
    setBusy(true)
    const row = { ...e, amount: Number(e.amount), party: e.party || null, reference: e.reference || null, description: e.description || null, source: 'manual' }
    // New entries belong to the side switched on in the header. Who did it is stamped by the database.
    const { error } = entry.id ? await supabase.from('cash_entries').update(row).eq('id', entry.id) : await supabase.from('cash_entries').insert({ ...row, is_third_party: tp })
    setBusy(false); if (error) setError(error.message); else onDone()
  }
  async function del() {
    if (!confirm('Delete this entry? This cannot be undone.')) return
    const { error } = await supabase.from('cash_entries').delete().eq('id', entry.id!)
    if (error) setError(error.message); else onDone()
  }
  const otherMethods = PAYMENT_METHODS.filter((m) => methodGroup(m) === 'Other')
  return (
    <Drawer title={entry.id ? 'Edit entry' : 'New entry'} subtitle={entry.id ? `Recorded by ${userName(entry as Row)}` : 'Saved under your name.'} onClose={onClose}
      footer={<>
        {entry.id && <button className="mr-auto inline-flex items-center gap-1.5 text-sm text-red-600" onClick={del}><Trash2 size={15} /> Delete</button>}
        {error && <span className="mr-2 text-sm text-red-600">{error}</span>}
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
      </>}>
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-slate-100 p-1">
        {(['in', 'out'] as const).map((d) => (
          <button key={d} type="button" onClick={() => setE({ ...e, direction: d, category: '' })}
            className={`flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold transition ${e.direction === d ? (d === 'in' ? 'bg-emerald-600 text-white shadow' : 'bg-rose-600 text-white shadow') : 'text-slate-500'}`}>
            {d === 'in' ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}{d === 'in' ? 'Money in' : 'Money out'}
          </button>
        ))}
      </div>

      <label className={`block rounded-2xl p-4 ring-1 ${inn ? 'bg-emerald-50/60 ring-emerald-100' : 'bg-rose-50/60 ring-rose-100'}`}>
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">Amount</span>
        <span className="mt-1 flex items-baseline gap-1">
          <span className={`text-3xl font-bold ${inn ? 'text-emerald-700' : 'text-rose-700'}`}>₹</span>
          <input className="w-full bg-transparent text-4xl font-bold tabular-nums text-ink outline-none placeholder:text-slate-300" type="number" min={0} step="0.01" inputMode="decimal"
            placeholder="0" value={e.amount} onChange={(x) => setE({ ...e, amount: x.target.value })} autoFocus />
        </span>
      </label>

      <div>
        <span className="label">Paid by</span>
        <div className="grid grid-cols-3 gap-2">
          {(['Cash', 'UPI'] as const).map((m) => {
            const I = METHOD_ICON[m], on = methodGroup(e.method) === m
            return (
              <button key={m} type="button" onClick={() => setE({ ...e, method: PAYMENT_METHODS.find((p) => methodGroup(p) === m) ?? m })}
                className={`flex flex-col items-center gap-1 rounded-xl py-3 text-sm font-medium ring-1 transition ${on ? `${METHOD_SOLID[m]} ring-transparent shadow` : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300'}`}>
                <I size={18} />{m}
              </button>
            )
          })}
          <label className={`relative flex flex-col items-center gap-1 rounded-xl py-3 text-sm font-medium ring-1 transition ${methodGroup(e.method) === 'Other' ? `${METHOD_SOLID.Other} ring-transparent shadow` : 'bg-white text-slate-600 ring-slate-200'}`}>
            <Landmark size={18} />{methodGroup(e.method) === 'Other' ? e.method : 'Other'}
            <select className="absolute inset-0 cursor-pointer opacity-0" value={methodGroup(e.method) === 'Other' ? e.method : ''} onChange={(x) => setE({ ...e, method: x.target.value })}>
              <option value="" disabled>Choose…</option>{otherMethods.map((m) => <option key={m}>{m}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div>
        <span className="label">Category</span>
        <div className="flex flex-wrap gap-1.5">
          {cats.map((c) => (
            <button key={c} type="button" onClick={() => setE({ ...e, category: c })}
              className={`rounded-full px-3 py-1.5 text-sm ring-1 transition ${e.category === c ? 'bg-ink text-white ring-ink' : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-400'}`}>{c}</button>
          ))}
        </div>
        <input className="input mt-2" placeholder="…or type another category" value={cats.includes(e.category as never) ? '' : e.category} onChange={(x) => setE({ ...e, category: x.target.value })} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className="label">{inn ? 'Received from' : 'Paid to'}</span><input className="input" value={e.party} onChange={(x) => setE({ ...e, party: x.target.value })} /></label>
        <label className="block"><span className="label">Date</span><input className="input" type="date" value={e.entry_date} onChange={(x) => setE({ ...e, entry_date: x.target.value })} /></label>
      </div>
      <label className="block"><span className="label">Reference / UTR</span><input className="input font-mono" placeholder={methodGroup(e.method) === 'UPI' ? 'UPI transaction ID' : 'Optional'} value={e.reference} onChange={(x) => setE({ ...e, reference: x.target.value })} /></label>
      <label className="block"><span className="label">Note</span><textarea className="input" rows={2} value={e.description} onChange={(x) => setE({ ...e, description: x.target.value })} /></label>
    </Drawer>
  )
}

// ───────────────────────── page ─────────────────────────

export default function CashFlow() {
  const { hasJob, myLocations } = useAuth()
  const canEdit = hasJob('accounts', 'cashflow')
  const { tp: tpSide } = useNetwork()

  const [preset, setPreset] = useState<Preset>('month')
  const [from, setFrom] = useState(''); const [to, setTo] = useState('')
  const [loc, setLoc] = useState('')
  const [method, setMethod] = useState<'' | MethodGroup>('')
  const [user, setUser] = useState('')
  const [dir, setDir] = useState<'' | 'in' | 'out'>('')
  const [source, setSource] = useState('')
  const [via, setVia] = useState<'' | Channel>('') // paid through: QR / Razorpay link / typed in
  const [q, setQ] = useState('')
  const [catSide, setCatSide] = useState<'out' | 'in'>('out')
  const [limit, setLimit] = useState(PAGE)

  const [rows, setRows] = useState<Row[] | null>(null)
  const [owed, setOwed] = useState({ exN: 0, exAmt: 0, pnN: 0, pnAmt: 0, dkN: 0, dkAmt: 0 })
  const [view, setView] = useState<Row | null>(null)
  const [edit, setEdit] = useState<Partial<Row> | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  // multi-select
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [selectMode, setSelectMode] = useState(false)
  const lastPick = useRef<number | null>(null)
  const [copiedSel, setCopiedSel] = useState(false)
  const [f, t] = range(preset, from, to)

  const load = useCallback(async () => {
    let qb = supabase.from('cash_entries').select('*').order('entry_date', { ascending: false }).order('created_at', { ascending: false }).limit(2000)
    if (f) qb = qb.gte('entry_date', f)
    if (t) qb = qb.lte('entry_date', t)
    if (loc) qb = qb.eq('location_id', loc)
    qb = qb.eq('is_third_party', tpSide) // only the side switched on in the header
    const { data } = await qb
    setRows(await attachWho((data as Row[]) ?? []))
    const [{ data: pn }, { data: en }, { data: dk }] = await Promise.all([
      supabase.from('payment_notes').select('amount').eq('status', 'pending'),
      supabase.from('expense_notes').select('amount').eq('status', 'pending'),
      supabase.from('docket_summary').select('amount_payable').in('status', ['Open', 'Billed']),
    ])
    const sumOf = (xs: unknown, k: string) => ((xs as Record<string, number>[]) ?? []).reduce((a, x) => a + Number(x[k] ?? 0), 0)
    const cnt = (xs: unknown) => ((xs as unknown[]) ?? []).length
    setOwed({ pnN: cnt(pn), pnAmt: sumOf(pn, 'amount'), exN: cnt(en), exAmt: sumOf(en, 'amount'), dkN: cnt(dk), dkAmt: sumOf(dk, 'amount_payable') })
  }, [f, t, loc, tpSide])
  useEffect(() => { load() }, [load])

  // "/" focuses search, Esc clears it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return
      if (e.key === '/') { e.preventDefault(); searchRef.current?.focus() }
      if (e.key === 'Escape') { setSel(new Set()); setSelectMode(false) }
    }
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => { setLimit(PAGE) }, [method, via, user, dir, source, q, f, t, loc, tpSide])

  // ── derived data ──
  const all = rows ?? []
  const userRows = useMemo(() => all.filter((r) => (!user || userKey(r) === user) && viaMatch(r.method, via)), [all, user, via])
  const base = useMemo(() => userRows.filter((r) => methodMatch(r.method, method)), [userRows, method])
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase()
    return base.filter((r) => (!dir || r.direction === dir) && (!source || r.source === source) &&
      (!term || `${r.category} ${r.party ?? ''} ${r.description ?? ''} ${r.reference ?? ''} ${r.method ?? ''} ${userName(r)}`.toLowerCase().includes(term)))
  }, [base, dir, source, q])

  const sum = (d: 'in' | 'out', xs: Row[]) => xs.reduce((a, r) => a + (r.direction === d ? Number(r.amount) : 0), 0)
  const inAmt = sum('in', base), outAmt = sum('out', base), net = inAmt - outAmt
  const inN = base.filter((r) => r.direction === 'in').length, outN = base.length - inN
  const fromBookings = base.reduce((a, r) => a + (r.source === 'booking_payment' ? Number(r.amount) : 0), 0)

  const byMethod = METHOD_GROUPS.map((g) => {
    const xs = userRows.filter((r) => methodGroup(r.method) === g)
    const i = sum('in', xs), o = sum('out', xs)
    return { g, i, o, n: i - o, c: xs.length }
  })

  const byUser = useMemo(() => {
    const m = new Map<string, { key: string; name: string; sample: Row; i: number; o: number; c: number; cash: number; upi: number }>()
    for (const r of all) {
      if (!methodMatch(r.method, method)) continue
      if (!viaMatch(r.method, via)) continue
      const k = userKey(r)
      const u = m.get(k) ?? { key: k, name: userName(r), sample: r, i: 0, o: 0, c: 0, cash: 0, upi: 0 }
      const amt = Number(r.amount), signed = r.direction === 'in' ? amt : -amt
      if (r.direction === 'in') u.i += amt; else u.o += amt
      if (methodGroup(r.method) === 'Cash') u.cash += signed
      if (methodGroup(r.method) === 'UPI') u.upi += signed
      u.c++; m.set(k, u)
    }
    const rank = (k: string) => (k === NO_USER ? 3 : k === SYSTEM ? 2 : k === ONLINE ? 1 : 0)
    return [...m.values()].sort((a, b) => rank(a.key) - rank(b.key) || b.i + b.o - (a.i + a.o))
  }, [all, method, via])
  const userOptions = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of all) m.set(userKey(r), userName(r))
    const rank = (k: string) => (k === NO_USER ? 3 : k === SYSTEM ? 2 : k === ONLINE ? 1 : 0)
    return [...m.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[1].localeCompare(b[1]))
  }, [all])
  const userLabel = userOptions.find(([k]) => k === user)?.[1]

  const days = useMemo(() => {
    const m: Record<string, { in: number; out: number }> = {}
    for (const r of base) { m[r.entry_date] ??= { in: 0, out: 0 }; m[r.entry_date][r.direction] += Number(r.amount) }
    return Object.entries(m).sort((a, b) => a[0].localeCompare(b[0])).slice(-31)
  }, [base])

  const cats = useMemo(() => Object.entries(base.filter((r) => r.direction === catSide)
    .reduce<Record<string, number>>((m, r) => ({ ...m, [r.category]: (m[r.category] ?? 0) + Number(r.amount) }), {}))
    .sort((a, b) => b[1] - a[1]), [base, catSide])

  const groups = useMemo(() => shown.slice(0, limit).reduce<[string, Row[]][]>((acc, r) => {
    const last = acc[acc.length - 1]
    if (last && last[0] === r.entry_date) last[1].push(r); else acc.push([r.entry_date, [r]])
    return acc
  }, []), [shown, limit])
  // day totals use every shown entry of that day, not just the visible slice
  const dayNet = useMemo(() => {
    const m: Record<string, number> = {}
    for (const r of shown) m[r.entry_date] = (m[r.entry_date] ?? 0) + (r.direction === 'in' ? 1 : -1) * Number(r.amount)
    return m
  }, [shown])

  // ── selection ──
  // drop ids that are no longer loaded (period / location / side changed)
  useEffect(() => {
    if (!rows) return
    setSel((s) => {
      if (!s.size) return s
      const ids = new Set(rows.map((r) => String(r.id)))
      const n = new Set([...s].filter((id) => ids.has(id)))
      return n.size === s.size ? s : n
    })
  }, [rows])
  const selecting = selectMode || sel.size > 0
  const picked = useMemo(() => all.filter((r) => sel.has(String(r.id))), [all, sel])
  const shownIds = useMemo(() => new Set(shown.map((r) => String(r.id))), [shown])
  const pickedHidden = picked.filter((r) => !shownIds.has(String(r.id))).length
  const pIn = sum('in', picked), pOut = sum('out', picked), pNet = pIn - pOut
  const pByMethod = METHOD_GROUPS.map((g) => {
    const xs = picked.filter((r) => methodGroup(r.method) === g)
    return { g, c: xs.length, n: sum('in', xs) - sum('out', xs) }
  }).filter((m) => m.c)
  const allShownPicked = shown.length > 0 && shown.every((r) => sel.has(String(r.id)))
  const someShownPicked = shown.some((r) => sel.has(String(r.id)))

  function pick(r: Row, shift: boolean) {
    const idx = shown.indexOf(r)
    const id = String(r.id)
    setSel((s) => {
      const n = new Set(s), on = !n.has(id)
      if (shift && lastPick.current !== null && idx >= 0) {
        const [a, b] = [Math.min(lastPick.current, idx), Math.max(lastPick.current, idx)]
        for (const x of shown.slice(a, b + 1)) { if (on) n.add(String(x.id)); else n.delete(String(x.id)) }
      } else if (on) n.add(id); else n.delete(id)
      return n
    })
    lastPick.current = idx
  }
  function pickMany(list: Row[], on: boolean) {
    setSel((s) => { const n = new Set(s); for (const r of list) { if (on) n.add(String(r.id)); else n.delete(String(r.id)) } return n })
  }
  const clearSel = () => { setSel(new Set()); setSelectMode(false); lastPick.current = null }
  async function copySel() {
    const text = [`Cash flow selection · ${plural(picked.length, 'entry', 'entries')}`,
      `In ${inr(pIn)} · Out ${inr(pOut)} · Net ${netTxt(pNet)}`,
      pByMethod.map((m) => `${m.g} ${netTxt(m.n)}`).join(' · '),
      '', ...picked.map((r) => `${fmtDate(r.entry_date)}  ${r.direction === 'in' ? '+' : '−'}${inr(r.amount)}  ${r.method ?? ''}  ${r.party || r.category}`)].join('\n')
    await navigator.clipboard?.writeText(text); setCopiedSel(true); setTimeout(() => setCopiedSel(false), 1500)
  }

  const owedTotal = owed.dkAmt + owed.exAmt + owed.pnAmt
  const payables = [
    { to: '/dockets', label: 'Carriers', amt: owed.dkAmt, sub: owed.dkN ? plural(owed.dkN, 'open docket') : 'Nothing due', icon: Plane, tone: 'bg-amber-100 text-amber-700' },
    { to: '/expense-notes', label: 'Expense notes', amt: owed.exAmt, sub: owed.exN ? `${plural(owed.exN, 'note')} to approve` : 'Nothing waiting', icon: ReceiptText, tone: 'bg-orange-100 text-orange-700' },
    { to: '/payment-notes', label: 'Payment notes', amt: owed.pnAmt, sub: owed.pnN ? `${plural(owed.pnN, 'note')} to approve` : 'Nothing waiting', icon: Wallet, tone: 'bg-violet-100 text-violet-700' },
  ]

  const filtersOn = !!(method || via || user || dir || source || q)
  const clearFilters = () => { setMethod(''); setVia(''); setUser(''); setDir(''); setSource(''); setQ('') }
  const periodLabel = preset === 'custom' ? (f && t ? `${fmtDate(f)} – ${fmtDate(t)}` : 'Pick dates') : PRESETS[preset]

  function exportCsv(list: Row[] = shown, suffix = '') {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const lines = ['Date,Time,Type,Category,Amount,Method,Party,Reference,Description,Source,Received / paid by,Last edited by,Last edited at',
      ...list.map((r) => [r.entry_date, fmtTime(recordedAt(r)), r.direction === 'in' ? 'In' : 'Out', r.category, r.amount, r.method, r.party, r.reference, r.description, SOURCE[r.source].label, userName(r),
        r.edited_at ? r.edited_by ?? 'System' : '', r.edited_at ? fmtDateTime(r.edited_at) : ''].map(esc).join(','))]
    const tag = [method, userLabel].filter(Boolean).join('-').replace(/[^\w-]+/g, '_')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })); a.download = `cashflow-${f}-to-${t}${tag ? `-${tag}` : ''}${suffix}.csv`; a.click()
  }

  // ── render ──
  return (
    <div className={`mx-auto max-w-[1400px] space-y-5 ${sel.size ? 'pb-44' : 'pb-12'}`}>
      {/* header */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
            <Wallet size={13} /> Accounts
            {tpSide && <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] tracking-normal text-white normal-case">Third party</span>}
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">Cash flow</h1>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost" onClick={() => exportCsv()} title="Download the entries shown as CSV"><Download size={16} /><span className="hidden sm:inline">Export</span></button>
          {canEdit && <button className="btn-primary" onClick={() => setEdit({})}><Plus size={16} /> New entry</button>}
        </div>
      </header>

      {/* period */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="-mx-4 flex gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
          {(Object.keys(PRESETS) as Preset[]).map((p) => (
            <button key={p} onClick={() => setPreset(p)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${preset === p ? 'bg-ink text-white shadow-sm' : 'text-slate-500 hover:bg-white hover:text-ink hover:shadow-sm'}`}>{PRESETS[p]}</button>
          ))}
        </div>
        {preset === 'custom' && (
          <div className="flex items-center gap-1.5">
            <input className="input w-auto py-1.5" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            <span className="text-slate-400">→</span>
            <input className="input w-auto py-1.5" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </div>
        )}
        {myLocations.length > 1 && (
          <select className="input w-auto py-1.5" value={loc} onChange={(e) => setLoc(e.target.value)}>
            <option value="">All locations</option>{myLocations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        )}
        {f && preset !== 'custom' && <span className="text-xs text-slate-400 sm:ml-1">{fmtDate(f)} – {fmtDate(t)}</span>}
      </div>

      {!rows ? (
        <div className="space-y-4">
          <div className="h-72 animate-pulse rounded-3xl bg-slate-200/70" />
          <div className="h-12 animate-pulse rounded-2xl bg-slate-200/60" />
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]"><div className="h-96 animate-pulse rounded-2xl bg-slate-200/50" /><div className="h-96 animate-pulse rounded-2xl bg-slate-200/50" /></div>
        </div>
      ) : (<>
        {/* ── balance hero ── */}
        <section className="overflow-hidden rounded-3xl bg-ink text-white shadow-xl shadow-slate-900/10">
          <div className="grid lg:grid-cols-[1fr_1.15fr]">
            <div className="flex flex-col justify-between p-5 sm:p-7">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-sm text-white/60">
                  <span>Net · {periodLabel}</span>
                  {method && <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-white">{method}</span>}
                  {via && <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-white">{CHANNELS.find(([k]) => k === via)?.[1]}</span>}
                  {userLabel && <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-white">{userLabel}</span>}
                </div>
                <div className={`mt-2 text-4xl font-bold tabular-nums tracking-tight sm:text-6xl ${net >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{netTxt(net)}</div>
                <p className="mt-1 text-xs text-white/40">{method === 'Cash' ? 'Cash that came in minus cash that went out' : 'Money in minus money out'}</p>
              </div>
              <div className="mt-6 grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-white/[0.06] p-3.5 ring-1 ring-white/10">
                  <div className="flex items-center gap-1.5 text-xs text-emerald-300"><ArrowDownLeft size={14} /> Money in</div>
                  <div className="mt-1 text-xl font-semibold tabular-nums sm:text-2xl">{inr(inAmt)}</div>
                  <div className="mt-0.5 truncate text-[11px] text-white/40">{plural(inN, 'entry', 'entries')} · {inr(fromBookings)} bookings</div>
                </div>
                <div className="rounded-2xl bg-white/[0.06] p-3.5 ring-1 ring-white/10">
                  <div className="flex items-center gap-1.5 text-xs text-rose-300"><ArrowUpRight size={14} /> Money out</div>
                  <div className="mt-1 text-xl font-semibold tabular-nums sm:text-2xl">{inr(outAmt)}</div>
                  <div className="mt-0.5 truncate text-[11px] text-white/40">{plural(outN, 'entry', 'entries')}</div>
                </div>
              </div>
            </div>
            <div className="border-t border-white/10 p-5 sm:p-7 lg:border-l lg:border-t-0"><FlowChart days={days} /></div>
          </div>
          {/* method tiles — also the method filter */}
          <div className="grid grid-cols-2 border-t border-white/10 sm:grid-cols-4">
            {byMethod.map((m) => {
              const I = METHOD_ICON[m.g], active = method === m.g
              return (
                <button key={m.g} onClick={() => setMethod(active ? '' : m.g)}
                  className={`group relative border-r border-white/10 p-3.5 text-left transition last:border-r-0 max-sm:even:border-r-0 max-sm:[&:nth-child(-n+2)]:border-b sm:p-5 ${active ? 'bg-white/10' : 'hover:bg-white/[0.04]'} ${method && !active ? 'opacity-50' : ''}`}>
                  {active && <span className="absolute inset-x-0 top-0 h-0.5 bg-emerald-300" />}
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-sm font-medium text-white/80"><I size={16} className="text-white/50" />{m.g}</span>
                    <span className="hidden text-[11px] text-white/40 sm:inline">{active ? 'Filtering · tap to clear' : `${m.c} entries`}</span>
                  </div>
                  <div className={`mt-1.5 text-lg font-bold tabular-nums sm:text-2xl ${m.n >= 0 ? 'text-white' : 'text-rose-300'}`}>{netTxt(m.n)}</div>
                  <div className="mt-1 hidden gap-3 text-[11px] text-white/45 sm:flex"><span>in {inr(m.i)}</span><span>out {inr(m.o)}</span></div>
                </button>
              )
            })}
          </div>
        </section>

        {/* ── who collected / payables / categories ── */}
        <div className="grid items-start gap-5 md:grid-cols-2 xl:grid-cols-3">
            <Panel title="Collected by" hint={method ? `${method} only · tap a person to filter` : 'Cash and UPI each person handled · tap to filter'}>
              <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto pb-1">
                {byUser.map((u) => {
                  const active = user === u.key
                  return (
                    <li key={u.key}>
                      <button onClick={() => setUser(active ? '' : u.key)} className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition sm:px-5 ${active ? 'bg-brand-50' : 'hover:bg-slate-50'}`}>
                        <Avatar r={u.sample} size="h-8 w-8 text-[11px]" />
                        <span className="min-w-0 flex-1">
                          <span className={`flex items-center gap-1.5 truncate text-sm font-medium ${isPerson(u.key) ? 'text-ink' : 'text-slate-400'}`}>{u.name}{active && <Check size={13} className="text-brand-600" />}</span>
                          <span className="flex gap-2 text-[11px] text-slate-400">
                            <span className={u.cash < 0 ? 'text-rose-600' : ''}>Cash {netTxt(u.cash)}</span>
                            <span className={u.upi < 0 ? 'text-rose-600' : ''}>UPI {netTxt(u.upi)}</span>
                          </span>
                        </span>
                        <span className="text-right">
                          <span className={`block text-sm font-semibold tabular-nums ${u.i - u.o >= 0 ? 'text-ink' : 'text-rose-700'}`}>{netTxt(u.i - u.o)}</span>
                          <span className="text-[10px] text-slate-400">{u.c} entries</span>
                        </span>
                      </button>
                    </li>
                  )
                })}
                {!byUser.length && <li className="px-5 py-6 text-center text-sm text-slate-400">Nobody yet in this period.</li>}
              </ul>
            </Panel>

            <Panel title="Still to pay out" hint="Not limited to the period or filters"
              right={<span className="text-right text-base font-bold tabular-nums text-ink">{inr(owedTotal)}</span>}>
              <div className="space-y-1 px-2 pb-2">
                {payables.map((p) => (
                  <Link key={p.to} to={p.to} className="group flex items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-slate-50">
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${p.tone}`}><p.icon size={17} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-ink">{p.label}</span>
                      <span className="block truncate text-[11px] text-slate-400">{p.sub}</span>
                    </span>
                    <span className={`text-sm font-semibold tabular-nums ${p.amt > 0 ? 'text-ink' : 'text-slate-300'}`}>{inr(p.amt)}</span>
                    <ChevronRight size={15} className="text-slate-300 transition group-hover:translate-x-0.5" />
                  </Link>
                ))}
              </div>
            </Panel>

            <Panel title="Top categories" right={<Segmented value={catSide} onChange={setCatSide} options={[['out', 'Out'], ['in', 'In']] as const} />}>
              <div className="space-y-3 px-4 pb-4 pt-1 sm:px-5">
                {cats.slice(0, 6).map(([c, v]) => {
                  const total = cats.reduce((a, x) => a + x[1], 0) || 1
                  return (
                    <div key={c}>
                      <div className="mb-1 flex justify-between gap-2 text-sm"><span className="truncate text-slate-600">{c}</span><span className="shrink-0 font-medium tabular-nums">{inr(v)} <span className="text-xs font-normal text-slate-400">{Math.round((v / total) * 100)}%</span></span></div>
                      <div className="h-1.5 rounded-full bg-slate-100"><div className={`h-1.5 rounded-full ${catSide === 'out' ? 'bg-rose-400' : 'bg-emerald-500'}`} style={{ width: `${(v / cats[0][1]) * 100}%` }} /></div>
                    </div>
                  )
                })}
                {!cats.length && <p className="py-4 text-center text-sm text-slate-400">Nothing in this period.</p>}
              </div>
            </Panel>
        </div>

        {/* ── sticky filters ── */}
        <div className="sticky top-14 z-20 -mx-4 border-y border-slate-200 bg-slate-50/90 px-4 py-2 backdrop-blur-md sm:top-16 sm:mx-0 sm:rounded-2xl sm:border sm:bg-white/90 sm:px-2.5 sm:shadow-sm">
          <div className="flex items-center gap-2 overflow-x-auto [scrollbar-width:none] lg:flex-wrap lg:overflow-visible">
            <Segmented value={method} onChange={setMethod} options={[['', 'All'], ['Cash', <><Banknote size={14} />Cash</>], ['UPI', <><Smartphone size={14} />UPI</>], ['Razorpay', <><CreditCard size={14} />Razorpay</>], ['Other', 'Other']] as const} />
            <select className={`input w-auto shrink-0 py-1.5 ${via ? 'ring-2 ring-brand-500' : ''}`} value={via} onChange={(e) => setVia(e.target.value as '' | Channel)} title="Paid through: QR (Quick booking / Razorpay), payment link, or typed in">
              <option value="">Paid through: any</option>{CHANNELS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </select>
            <Segmented value={dir} onChange={setDir} options={[['', 'In & out'], ['in', 'In'], ['out', 'Out']] as const} />
            <select className={`input w-auto shrink-0 py-1.5 ${user ? 'ring-2 ring-brand-500' : ''}`} value={user} onChange={(e) => setUser(e.target.value)} title="Received / paid by">
              <option value="">Received by: anyone</option>{userOptions.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </select>
            <select className={`input w-auto shrink-0 py-1.5 ${source ? 'ring-2 ring-brand-500' : ''}`} value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">All sources</option>{Object.entries(SOURCE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <div className="relative min-w-[13rem] flex-1">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input ref={searchRef} className="input py-1.5 pl-9 pr-9" placeholder="Search party, AWB, UTR, person…" value={q}
                onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (setQ(''), e.currentTarget.blur())} />
              {q ? <button className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-ink" onClick={() => setQ('')}><X size={14} /></button>
                : <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 text-[10px] text-slate-400 sm:block">/</kbd>}
            </div>
            {filtersOn && <button onClick={clearFilters} className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-500 hover:bg-slate-100 hover:text-ink"><X size={14} /> Clear</button>}
          </div>
        </div>

        {/* ── ledger ── */}
        <div>
          {/* ledger */}
          <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
            <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
              <div className="flex min-w-0 items-center gap-3">
                {!!shown.length && (
                  <Tick on={allShownPicked} partial={someShownPicked} className={selecting ? 'lg:hidden' : 'hidden sm:grid lg:hidden'}
                    onClick={() => pickMany(shown, !allShownPicked)} />
                )}
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-ink">Ledger</h2>
                  <p className="truncate text-xs text-slate-400">
                    {sel.size ? <span className="font-medium text-brand-700">{sel.size} selected · </span> : null}
                    {plural(shown.length, 'entry', 'entries')}{filtersOn && ' match your filters'}
                  </p>
                </div>
                {!!shown.length && (
                  <button onClick={() => (selecting ? clearSel() : setSelectMode(true))}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition ${selecting ? 'bg-brand-50 text-brand-700' : 'text-slate-500 hover:bg-slate-100'}`}>
                    <ListChecks size={14} /> {selecting ? 'Done' : 'Select'}
                  </button>
                )}
              </div>
              <div className="text-right">
                <div className="text-[10px] font-medium uppercase tracking-wide text-slate-400">Shown net</div>
                <div className={`text-base font-bold tabular-nums ${sum('in', shown) - sum('out', shown) >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{netTxt(sum('in', shown) - sum('out', shown))}</div>
              </div>
            </header>

            {!shown.length ? (
              <div className="px-6 py-16 text-center">
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-400"><Wallet size={24} /></span>
                <div className="mt-3 font-semibold text-ink">{filtersOn ? 'Nothing matches' : 'No entries yet'}</div>
                <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">{filtersOn ? 'Try a different method, person or search.' : 'Booking payments appear here automatically. Add rent, fuel, salaries and other expenses with New entry.'}</p>
                {filtersOn && <button className="btn-ghost mx-auto mt-4" onClick={clearFilters}><X size={15} /> Clear filters</button>}
              </div>
            ) : (
              <>
                {/* desktop: table */}
                <div className="hidden overflow-x-auto lg:block">
                  <table className="w-full text-sm">
                    <thead className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      <tr>
                        <th className="w-10 py-3 pl-5"><Tick on={allShownPicked} partial={someShownPicked} className="!h-4 !w-4" onClick={() => pickMany(shown, !allShownPicked)} /></th>
                        <th className="py-3 pr-3 font-semibold">Date</th>
                        <th className="px-3 py-3 font-semibold">Details</th>
                        <th className="px-3 py-3 font-semibold">Category</th>
                        <th className="px-3 py-3 font-semibold">Method</th>
                        <th className="px-3 py-3 font-semibold">Source</th>
                        <th className="px-3 py-3 font-semibold" title="Who received the money (in) or paid it (out)">Received / paid by</th>
                        <th className="py-3 pl-3 pr-5 text-right font-semibold">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {shown.slice(0, limit).map((r) => {
                        const on = sel.has(String(r.id)), inn = r.direction === 'in'
                        return (
                          <tr key={r.id} onClick={(e) => (selecting ? pick(r, e.shiftKey) : setView(r))} onMouseDown={(e) => e.shiftKey && e.preventDefault()}
                            className={`group cursor-pointer align-top transition ${on ? 'bg-brand-50/70 hover:bg-brand-50' : 'hover:bg-slate-50/80'}`}>
                            <td className="py-4 pl-5">
                              <Tick on={on} onClick={(e) => pick(r, e.shiftKey)} className={`mt-0.5 !h-4 !w-4 ${selecting || on ? '' : 'opacity-0 group-hover:opacity-100'}`} />
                            </td>
                            <td className="whitespace-nowrap py-4 pr-3">
                              <div className="text-slate-600">{fmtDate(r.entry_date)}</div>
                              {recordedAt(r) && <div className="mt-0.5 text-xs text-slate-400">{fmtTime(recordedAt(r))}</div>}
                            </td>
                            <td className="w-[34%] max-w-0 px-3 py-4">
                              <div className="truncate text-[15px] font-medium text-ink">{r.party || '—'}</div>
                              <div className="mt-0.5 truncate text-xs">
                                {r.shipment_id
                                  ? <Link to={`/shipments/${r.shipment_id}`} onClick={(e) => e.stopPropagation()} className="text-brand-700 hover:underline" title={r.description ?? ''}>{r.description || 'Open shipment'}</Link>
                                  : <span className="text-slate-500" title={r.description ?? ''}>{r.description}</span>}
                              </div>
                            </td>
                            <td className="px-3 py-4 text-slate-700">{r.category}</td>
                            <td className="px-3 py-4">
                              <MethodChip method={r.method} />
                              {r.reference && <div className="mt-1 max-w-[10rem] truncate font-mono text-xs text-slate-400" title={r.reference}>{r.reference}</div>}
                            </td>
                            <td className="px-3 py-4"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${SOURCE[r.source].cls}`}>{SOURCE[r.source].label}</span></td>
                            <td className="px-3 py-4">
                              <span className="flex items-center gap-2.5">
                                <Avatar r={r} size="h-8 w-8 text-[11px]" />
                                <span className="min-w-0">
                                  <span className={`block max-w-[11rem] truncate ${isPerson(userKey(r)) ? 'text-ink' : 'text-slate-400'}`}>{userName(r)}</span>
                                  {r.edited_at && <span className="block max-w-[11rem] truncate text-[11px] text-amber-600" title={fmtDateTime(r.edited_at)}>edited by {r.edited_by ?? 'System'}</span>}
                                </span>
                              </span>
                            </td>
                            <td className={`whitespace-nowrap py-4 pl-3 pr-5 text-right text-base font-semibold tabular-nums ${inn ? 'text-emerald-700' : 'text-rose-700'}`}>{inn ? '+' : '−'}{inr(r.amount)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {/* phones: grouped by day */}
                <div className="lg:hidden">
                {groups.map(([d, list]) => (
                  <div key={d} className="group/day">
                    <div className="flex items-center justify-between bg-slate-50/80 px-4 py-1.5 text-xs sm:px-5">
                      <span className="flex items-center gap-3">
                        {(() => {
                          const dayRows = shown.filter((r) => r.entry_date === d)
                          const on = dayRows.every((r) => sel.has(String(r.id))), some = dayRows.some((r) => sel.has(String(r.id)))
                          return <Tick on={on} partial={some} className={`!h-4 !w-4 ${selecting ? '' : 'hidden sm:grid sm:opacity-0 sm:group-hover/day:opacity-100'} ${some ? 'sm:!opacity-100' : ''}`} onClick={() => pickMany(dayRows, !on)} />
                        })()}
                        <span className="font-semibold text-slate-600">{dayTitle(d)}</span>
                      </span>
                      <span className={`font-semibold tabular-nums ${(dayNet[d] ?? 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{netTxt(dayNet[d] ?? 0)}</span>
                    </div>
                    <ul className="divide-y divide-slate-100">
                      {list.map((r) => {
                        const g = methodGroup(r.method), MI = METHOD_ICON[g], inn = r.direction === 'in'
                        const on = sel.has(String(r.id))
                        return (
                          <li key={r.id}>
                            <button onClick={(e) => (selecting ? pick(r, e.shiftKey) : setView(r))} onMouseDown={(e) => e.shiftKey && e.preventDefault()}
                              className={`group grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left transition sm:px-5 ${on ? 'bg-brand-50/70 hover:bg-brand-50' : 'hover:bg-slate-50/80'}`}>
                              <span className="flex items-center gap-3">
                              <Tick on={on} onClick={(e) => pick(r, e.shiftKey)}
                                className={selecting ? '' : 'hidden sm:grid sm:opacity-0 sm:group-hover:opacity-100'} />
                              <span className={`relative grid h-10 w-10 place-items-center rounded-xl ${METHOD_DOT[g]}`}>
                                <MI size={18} />
                                <span className={`absolute -bottom-1 -right-1 grid h-[18px] w-[18px] place-items-center rounded-full ring-2 ring-white ${inn ? 'bg-emerald-500' : 'bg-rose-500'} text-white`}>
                                  {inn ? <ArrowDownLeft size={10} strokeWidth={3} /> : <ArrowUpRight size={10} strokeWidth={3} />}
                                </span>
                              </span>
                              </span>
                              <span className="min-w-0">
                                <span className="flex items-center gap-2">
                                  <span className="truncate text-[15px] font-medium text-ink">{r.party || r.category}</span>
                                  <span className={`hidden shrink-0 rounded-full px-1.5 py-px text-[10px] font-medium ring-1 sm:inline ${SOURCE[r.source].cls}`}>{SOURCE[r.source].label}</span>
                                </span>
                                <span className="mt-0.5 block truncate text-xs text-slate-500">{r.party ? r.category : ''}{r.party && r.description ? ' · ' : ''}{r.description}</span>
                                <span className="mt-1 flex min-w-0 items-center gap-1.5 text-[11px] text-slate-400">
                                  <Avatar r={r} size="h-4 w-4 text-[8px]" />
                                  <span className={`truncate ${isPerson(userKey(r)) ? 'text-slate-600' : ''}`}>{userName(r)}</span>
                                  {recordedAt(r) && <span className="shrink-0">· {fmtTime(recordedAt(r))}</span>}
                                  {r.edited_at && <span className="shrink-0 text-amber-600">· edited</span>}
                                  {r.reference && <span className="hidden truncate font-mono sm:inline">· {r.reference}</span>}
                                </span>
                              </span>
                              <span className="flex items-center gap-2">
                                <span className="text-right">
                                  <span className={`block text-base font-semibold tabular-nums ${inn ? 'text-emerald-700' : 'text-rose-700'}`}>{inn ? '+' : '−'}{inr(r.amount)}</span>
                                  <span className="mt-0.5 inline-block"><MethodChip method={r.method} small /></span>
                                </span>
                                <ChevronRight size={16} className="hidden text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500 sm:block" />
                              </span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ))}
                </div>
                {shown.length > limit && (
                  <div className="border-t border-slate-100 p-3 text-center">
                    <button className="btn-ghost mx-auto" onClick={() => setLimit((n) => n + PAGE)}>Show {Math.min(PAGE, shown.length - limit)} more · {shown.length - limit} left</button>
                  </div>
                )}
                <footer className="flex flex-wrap justify-between gap-2 border-t border-slate-100 bg-slate-50 px-4 py-3 text-sm sm:px-5">
                  <span className="text-slate-500">{plural(shown.length, 'entry', 'entries')}</span>
                  <span className="flex gap-4 tabular-nums">
                    <span className="text-emerald-700">+{inr(sum('in', shown))}</span>
                    <span className="text-rose-700">−{inr(sum('out', shown))}</span>
                  </span>
                </footer>
              </>
            )}
          </section>

        </div>
      </>)}

      {/* ── selection total bar ── */}
      {sel.size > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-3 z-40 flex justify-center px-3 sm:bottom-5">
          <div className="pointer-events-auto w-full max-w-3xl overflow-hidden rounded-2xl bg-ink text-white shadow-2xl shadow-slate-900/30 ring-1 ring-white/10">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-white/45">Selected</div>
                <div className="text-sm font-semibold">{plural(picked.length, 'entry', 'entries')}</div>
                {pickedHidden > 0 && <div className="text-[10px] text-amber-300">{pickedHidden} hidden by filters</div>}
              </div>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-emerald-300/80">In</div>
                <div className="text-sm font-semibold tabular-nums">{inr(pIn)}</div>
              </div>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-rose-300/80">Out</div>
                <div className="text-sm font-semibold tabular-nums">{inr(pOut)}</div>
              </div>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-white/45">{pIn && pOut ? 'Net' : 'Total'}</div>
                <div className={`text-2xl font-bold tabular-nums ${pNet >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{pIn && pOut ? netTxt(pNet) : inr(pIn || pOut)}</div>
              </div>
              <div className="ml-auto flex items-center gap-1">
                <button onClick={copySel} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-white/80 hover:bg-white/10 hover:text-white" title="Copy totals and lines">
                  {copiedSel ? <Check size={15} className="text-emerald-300" /> : <Copy size={15} />}<span className="hidden sm:inline">{copiedSel ? 'Copied' : 'Copy'}</span>
                </button>
                <button onClick={() => exportCsv(picked, '-selected')} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-white/80 hover:bg-white/10 hover:text-white" title="Download the selected entries as CSV">
                  <Download size={15} /><span className="hidden sm:inline">Export</span>
                </button>
                <button onClick={clearSel} className="grid h-8 w-8 place-items-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white" title="Clear selection (Esc)"><X size={16} /></button>
              </div>
            </div>
            {pByMethod.length > 0 && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-white/10 bg-white/[0.03] px-4 py-2 text-[11px] text-white/55 sm:px-5">
                {pByMethod.map((m) => {
                  const I = METHOD_ICON[m.g]
                  return <span key={m.g} className="inline-flex items-center gap-1.5"><I size={12} />{m.g} <b className={`font-semibold tabular-nums ${m.n >= 0 ? 'text-white' : 'text-rose-300'}`}>{netTxt(m.n)}</b><span className="text-white/35">({m.c})</span></span>
                })}
                <span className="ml-auto hidden text-white/35 sm:inline">Shift-click to select a range · Esc to clear</span>
              </div>
            )}
          </div>
        </div>
      )}

      {view && !edit && <EntryDetail r={view} canEdit={canEdit} onClose={() => setView(null)} onEdit={() => setEdit(view)} />}
      {edit && <EntryForm entry={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); setView(null); load() }} />}
    </div>
  )
}